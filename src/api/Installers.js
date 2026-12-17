import axios from "axios";
const API_URL = import.meta.env.VITE_API_BASE_URL;
import { getToken } from "./Auth";

const getInstallerMapData = async () => {
  let token = getToken();
  return await axios
    .get(`${API_URL}/installer/map-data`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    })
    .then((res) => {
      return res?.data;
    })
    .catch((err) => {
      console.log(err);
      return { success: false, message: err.message, data: [] };
    });
};

const geocodePlace = async (query) => {
  let token = getToken();
  return await axios
    .get(`${API_URL}/installer/geocode-place`, {
      params: { q: query },
      headers: {
        Authorization: `Bearer ${token}`,
      },
    })
    .then((res) => {
      return res?.data;
    })
    .catch((err) => {
      console.log(err);
      return { success: false, message: err.message };
    });
};

const updateInstaller = async (id, data) => {
  let token = getToken();
  return await axios
    .put(`${API_URL}/installer/update/${id}`, data, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    })
    .then((res) => {
      return res?.data;
    })
    .catch((err) => {
      console.log(err);
      return { success: false, message: err.response?.data?.message || err.message };
    });
};

const deleteInstaller = async (id) => {
  let token = getToken();
  return await axios
    .delete(`${API_URL}/installer/delete/${id}`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    })
    .then((res) => {
      return res?.data;
    })
    .catch((err) => {
      console.log(err);
      return { success: false, message: err.response?.data?.message || err.message };
    });
};

const getInstallerDevices = async (id) => {
  let token = getToken();
  return await axios
    .get(`${API_URL}/installer/${id}/devices`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    })
    .then((res) => {
      return res?.data;
    })
    .catch((err) => {
      console.log(err);
      return { success: false, message: err.response?.data?.message || err.message, data: [] };
    });
};

export {
  getInstallerMapData,
  geocodePlace,
  updateInstaller,
  deleteInstaller,
  getInstallerDevices,
};
