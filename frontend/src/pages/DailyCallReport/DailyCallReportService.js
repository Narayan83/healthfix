import axios from "axios";
import { BASE_URL } from "../../Config";
import { listAssignedAreaOptions } from "../AreaMaster/AreaService";

const base = `${BASE_URL}/api/daily-call-reports`;

export const checkYesterdayRequirement = (entryDate) =>
  axios.get(`${base}/yesterday-check`, { params: { entry_date: entryDate } });

export const submitDailyCallReport = (payload) =>
  axios.post(base, payload, { headers: { "Content-Type": "application/json" } });

export const submitDailyCallReportsBatch = (payload) =>
  axios.post(`${base}/batch`, payload, { headers: { "Content-Type": "application/json" } });

export const getMyDailyCallReports = (entryDate) =>
  axios.get(`${base}/mine`, { params: { entry_date: entryDate } });

export const getMyDailyCallReportsRange = (fromDate, toDate) =>
  axios.get(`${base}/mine`, { params: { from_date: fromDate, to_date: toDate } });

export const getMyDailyCallReportHistory = () => axios.get(`${base}/mine/history`);

export const replaceMyDailyCallDraft = (payload) =>
  axios.put(`${base}/mine`, payload, { headers: { "Content-Type": "application/json" } });

export const finalSubmitMyDailyCallReports = (entryDate) =>
  axios.post(
    `${base}/final-submit`,
    { entry_date: entryDate },
    { headers: { "Content-Type": "application/json" } }
  );

export const listReportAreaOptions = listAssignedAreaOptions;

export const listDoctorsByArea = (areaIds, headQuarterIds = [], filter = "") =>
  axios.get(`${BASE_URL}/api/doctor-masters`, {
    params: {
      page: 1,
      limit: 1000,
      area_ids: areaIds.join(","),
      head_quarter_ids: headQuarterIds.join(","),
      status: "active",
      filter,
    },
  });

export const listChemistsByArea = (areaIds, headQuarterIds = [], filter = "") =>
  axios.get(`${BASE_URL}/api/chemist-masters`, {
    params: {
      page: 1,
      limit: 1000,
      area_ids: areaIds.join(","),
      head_quarter_ids: headQuarterIds.join(","),
      status: "active",
      filter,
    },
  });
