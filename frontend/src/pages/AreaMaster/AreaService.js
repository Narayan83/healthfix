import axios from "axios";
import { BASE_URL } from "../../Config";

const base = `${BASE_URL}/api/areas`;

export const listAreas = (page, limit, filter) =>
  axios.get(base, { params: { page, limit, filter } });

export const listAreaOptions = () => axios.get(`${base}/options`);

export const getArea = (id) => axios.get(`${base}/${id}`);

export const createArea = (data) => axios.post(base, data);

export const updateArea = (id, data) => axios.put(`${base}/${id}`, data);

export const deleteArea = (id) => axios.delete(`${base}/${id}`);

export const listAssignedAreaOptions = () =>
  axios.get(`${base}/assigned-options`);
