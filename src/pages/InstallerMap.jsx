import React, { useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, TileLayer, Marker, Popup, GeoJSON, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Modal, Form, Input, Checkbox, Popconfirm, message } from "antd";
import { Pencil, Trash2 } from "lucide-react";
import {
  getInstallerMapData,
  geocodePlace,
  updateInstaller,
  deleteInstaller,
  getInstallerDevices,
} from "../api/Installers";

const MILES_RADIUS = 50;
const US_CENTER = [39.5, -98.35];

function haversineMiles(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const R = 3958.8;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(a));
}

function makeDotIcon(color) {
  return L.divIcon({
    className: "installer-dot-icon",
    html: `<div style="width:14px;height:14px;border-radius:50%;background:${color};border:2px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,0.25);"></div>`,
    iconSize: [14, 14],
    iconAnchor: [7, 7],
    popupAnchor: [0, -8],
  });
}
const exactIcon = makeDotIcon("#4f46e5");
const approxIcon = makeDotIcon("#f97316");

// A single address has no "shape" to draw (unlike a ZIP or city), so it gets
// a distinct pin instead of a boundary fill.
const searchPinIcon = L.divIcon({
  className: "search-pin-icon",
  html: `<svg width="28" height="38" viewBox="0 0 28 38" xmlns="http://www.w3.org/2000/svg"><path d="M14 0C6.3 0 0 6.3 0 14c0 10.5 14 24 14 24s14-13.5 14-24C28 6.3 21.7 0 14 0z" fill="#2563eb" stroke="#fff" stroke-width="2"/><circle cx="14" cy="14" r="5" fill="#fff"/></svg>`,
  iconSize: [28, 38],
  iconAnchor: [14, 38],
  popupAnchor: [0, -34],
});

// Imperatively flies/fits the map to a target whenever it changes; lives
// inside MapContainer since react-leaflet's useMap only works in a map
// descendant. `target.bounds` (e.g. a ZIP/city boundary) takes precedence
// over a plain lat/lng/zoom fly-to.
function FlyToController({ target }) {
  const map = useMap();
  useEffect(() => {
    if (!target) return;
    if (target.bounds) {
      map.fitBounds(target.bounds, { padding: [40, 40], maxZoom: 13 });
    } else {
      map.flyTo([target.lat, target.lng], target.zoom || 11, { duration: 1 });
    }
  }, [target, map]);
  return null;
}

const InstallerMap = () => {
  const [installers, setInstallers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [textQuery, setTextQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [areaQuery, setAreaQuery] = useState("");
  const [areaFilter, setAreaFilter] = useState(null); // { lat, lng, label }
  const [areaLoading, setAreaLoading] = useState(false);
  const [searchBoundary, setSearchBoundary] = useState(null); // GeoJSON geometry (zip/city), or null
  const [searchPin, setSearchPin] = useState(null); // { lat, lng } for an address search, or null
  const [flyTarget, setFlyTarget] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [selectedDevices, setSelectedDevices] = useState([]);
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [devicesError, setDevicesError] = useState(null);
  const [editingInstaller, setEditingInstaller] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [editForm] = Form.useForm();
  const markerRefs = useRef({});

  const loadData = async () => {
    setLoading(true);
    const res = await getInstallerMapData();
    if (res?.success) {
      setInstallers(res.data || []);
    } else {
      message.error(res?.message || "Failed to load installer data");
    }
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  // Fetched on demand only for the selected installer, not for every
  // installer up front — keeps the map's initial load to a single request.
  useEffect(() => {
    if (!selectedId) {
      setSelectedDevices([]);
      setDevicesError(null);
      return;
    }
    let cancelled = false;
    setDevicesLoading(true);
    setDevicesError(null);
    getInstallerDevices(selectedId).then((res) => {
      if (cancelled) return;
      if (res?.success) {
        setSelectedDevices(res.data || []);
      } else {
        setSelectedDevices([]);
        setDevicesError(res?.message || "Failed to load devices");
      }
      setDevicesLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const visible = useMemo(() => {
    const q = textQuery.trim().toLowerCase();
    return installers.filter((i) => {
      if (typeFilter === "physical" && !i.physicalLocation) return false;
      if (typeFilter === "remote" && !i.remoteInstaller) return false;
      if (typeFilter === "unmapped" && i.lat != null) return false;

      if (q) {
        const haystack = [
          i.fullName,
          i.companyName,
          i.city,
          i.state,
          i.zipCode,
          ...(i.citiesServiced || []),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      if (areaFilter) {
        if (i.lat == null) return false;
        if (
          haversineMiles(areaFilter.lat, areaFilter.lng, i.lat, i.lng) >
          MILES_RADIUS
        )
          return false;
      }

      return true;
    });
  }, [installers, typeFilter, textQuery, areaFilter]);

  const mappedVisible = useMemo(
    () => visible.filter((i) => i.lat != null),
    [visible],
  );
  const mappedCount = useMemo(
    () => installers.filter((i) => i.lat != null).length,
    [installers],
  );

  const selectedInstaller = useMemo(
    () => installers.find((i) => i.id === selectedId) || null,
    [installers, selectedId],
  );

  const handleSelect = (installer) => {
    setSelectedId(installer.id);
    if (installer.lat != null) {
      setFlyTarget({ lat: installer.lat, lng: installer.lng, zoom: 12, _t: Date.now() });
      setTimeout(() => {
        markerRefs.current[installer.id]?.openPopup();
      }, 350);
    }
  };

  const handleAreaSearch = async () => {
    const query = areaQuery.trim();
    if (!query) return;
    setAreaLoading(true);
    try {
      const res = await geocodePlace(query);
      if (res?.success) {
        setAreaFilter({ lat: res.lat, lng: res.lng, label: res.placeName });

        if (res.boundary) {
          setSearchBoundary(res.boundary);
          setSearchPin(null);
          const bounds = L.geoJSON(res.boundary).getBounds();
          setFlyTarget({ bounds, _t: Date.now() });
        } else {
          setSearchBoundary(null);
          const isAddress = res.featureType === "address";
          setSearchPin(isAddress ? { lat: res.lat, lng: res.lng } : null);
          setFlyTarget({
            lat: res.lat,
            lng: res.lng,
            zoom: isAddress ? 14 : 9,
            _t: Date.now(),
          });
        }
      } else {
        message.warning(res?.message || "Couldn't find that place");
      }
    } finally {
      setAreaLoading(false);
    }
  };

  const clearAreaFilter = () => {
    setAreaFilter(null);
    setSearchBoundary(null);
    setSearchPin(null);
  };

  const handleOpenEdit = (installer) => {
    setEditingInstaller(installer);
    editForm.setFieldsValue({
      fullName: installer.fullName || "",
      companyName: installer.companyName || "",
      email: installer.email || "",
      phone: installer.phone || "",
      address: installer.address || "",
      city: installer.city || "",
      state: installer.state || "",
      zipCode: installer.zipCode || "",
      citiesServiced: (installer.citiesServiced || []).join(", "),
      physicalLocation: !!installer.physicalLocation,
      remoteInstaller: !!installer.remoteInstaller,
    });
  };

  const handleCloseEdit = () => {
    setEditingInstaller(null);
    editForm.resetFields();
  };

  const handleSaveEdit = async () => {
    const values = await editForm.validateFields();
    setSavingEdit(true);
    const res = await updateInstaller(editingInstaller.id, values);
    setSavingEdit(false);
    if (res?.success) {
      setInstallers((prev) =>
        prev.map((i) => (i.id === editingInstaller.id ? res.data : i)),
      );
      message.success("Installer updated");
      handleCloseEdit();
    } else {
      message.error(res?.message || "Failed to update installer");
    }
  };

  const handleDelete = async (installer) => {
    setDeletingId(installer.id);
    const res = await deleteInstaller(installer.id);
    setDeletingId(null);
    if (res?.success) {
      setInstallers((prev) => prev.filter((i) => i.id !== installer.id));
      if (selectedId === installer.id) setSelectedId(null);
      message.success("Installer deleted");
    } else {
      message.error(res?.message || "Failed to delete installer");
    }
  };

  const chips = [
    { key: "all", label: "All" },
    { key: "physical", label: "Physical shop" },
    { key: "remote", label: "Remote" },
    { key: "unmapped", label: "No location" },
  ];

  return (
    <div className="bg-gray-100 flex flex-col items-center justify-center">
      <div className="bg-white rounded-lg shadow-lg p-4 md:p-6 m-4 w-full max-w-[calc(100vw-32px)] h-[calc(100vh-100px)] flex flex-col md:flex-row gap-4 overflow-hidden">
        {/* Sidebar */}
        <div className="w-full md:w-[320px] flex-[0_0_62%] md:flex-none md:flex-shrink-0 min-h-0 flex flex-col border border-gray-200 rounded-lg overflow-hidden">
          <div className="p-4 border-b border-gray-200">
            <h2 className="text-lg font-semibold">Installer Map</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              {loading
                ? "Loading installers…"
                : `${installers.length} installers · ${mappedCount} on map`}
            </p>
          </div>

          <div className="p-4 border-b border-gray-200 space-y-3">
            <div>
              <label className="block text-xs text-gray-500 mb-1">
                Search by name, company, or city
              </label>
              <input
                type="text"
                value={textQuery}
                onChange={(e) => setTextQuery(e.target.value)}
                placeholder="e.g. Houston, Acme Installs…"
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs text-gray-500 mb-1">
                Find installers near a place
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={areaQuery}
                  onChange={(e) => setAreaQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAreaSearch();
                    }
                  }}
                  placeholder="City, state, or ZIP"
                  className="flex-1 px-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <button
                  onClick={handleAreaSearch}
                  disabled={areaLoading}
                  className="px-3 py-2 text-sm bg-indigo-600 text-white rounded-md hover:bg-indigo-700 disabled:opacity-60"
                >
                  {areaLoading ? "…" : "Go"}
                </button>
              </div>
              {areaFilter && (
                <div className="mt-2 flex items-center justify-between bg-indigo-50 border border-indigo-200 rounded-md px-3 py-2 text-xs text-indigo-800">
                  <span>
                    Within {MILES_RADIUS} mi of {areaFilter.label}
                  </span>
                  <button
                    onClick={clearAreaFilter}
                    className="text-indigo-500 hover:text-indigo-700 ml-2"
                    title="Clear"
                  >
                    ✕
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {chips.map((chip) => (
                <button
                  key={chip.key}
                  onClick={() => setTypeFilter(chip.key)}
                  className={`text-xs px-3 py-1 rounded-full border ${
                    typeFilter === chip.key
                      ? "bg-indigo-600 text-white border-indigo-600"
                      : "bg-white text-gray-600 border-gray-300 hover:border-indigo-400"
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 min-h-[72px] overflow-y-auto">
            {!loading && visible.length === 0 && (
              <div className="p-6 text-center text-sm text-gray-400">
                No installers match your filters.
              </div>
            )}
            {visible
              .slice()
              .sort((a, b) => (a.fullName || "").localeCompare(b.fullName || ""))
              .map((installer) => {
                const dotColor =
                  installer.lat == null
                    ? "bg-gray-300"
                    : installer.locationType === "approximate"
                      ? "bg-orange-500"
                      : "bg-indigo-600";
                const locText =
                  installer.address ||
                  (installer.citiesServiced?.length
                    ? `Services: ${installer.citiesServiced.join(", ")}`
                    : "") ||
                  "No location on file";
                return (
                  <div
                    key={installer.id}
                    onClick={() => handleSelect(installer)}
                    className={`px-4 py-3 border-b border-gray-100 cursor-pointer hover:bg-gray-50 group ${
                      selectedId === installer.id ? "bg-indigo-50" : ""
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-sm font-semibold text-gray-800">
                        {installer.fullName || "Unnamed installer"}
                      </div>
                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 shrink-0">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenEdit(installer);
                          }}
                          title="Edit installer"
                          className="p-1 rounded text-gray-400 hover:text-indigo-600 hover:bg-indigo-50"
                        >
                          <Pencil size={14} />
                        </button>
                        <Popconfirm
                          title="Delete this installer?"
                          description="This cannot be undone."
                          okText="Yes, delete"
                          okButtonProps={{ danger: true }}
                          cancelText="No"
                          onConfirm={(e) => {
                            e?.stopPropagation?.();
                            handleDelete(installer);
                          }}
                          onCancel={(e) => e?.stopPropagation?.()}
                        >
                          <button
                            onClick={(e) => e.stopPropagation()}
                            title="Delete installer"
                            disabled={deletingId === installer.id}
                            className="p-1 rounded text-gray-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-50"
                          >
                            <Trash2 size={14} />
                          </button>
                        </Popconfirm>
                      </div>
                    </div>
                    {installer.companyName && (
                      <div className="text-xs text-gray-500">{installer.companyName}</div>
                    )}
                    <div className="text-xs text-gray-400 mt-1 flex items-center gap-1.5">
                      <span className={`inline-block w-2 h-2 rounded-full ${dotColor}`} />
                      <span className="truncate">{locText}</span>
                    </div>
                  </div>
                );
              })}
          </div>

          {selectedId && (
            <div className="border-t border-gray-200 max-h-[140px] md:max-h-[240px] flex flex-col">
              <div className="px-4 py-2 border-b border-gray-100 bg-purple-700">
                <div className="text-xs font-semibold text-white truncate">
                  Devices installed by{" "}
                  {selectedInstaller?.fullName || "this installer"}
                </div>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto">
                {devicesLoading && (
                  <div className="p-4 text-center text-xs text-gray-400">
                    Loading devices…
                  </div>
                )}
                {!devicesLoading && devicesError && (
                  <div className="p-4 text-center text-xs text-red-500">
                    {devicesError}
                  </div>
                )}
                {!devicesLoading && !devicesError && selectedDevices.length === 0 && (
                  <div className="p-4 text-center text-xs text-gray-400">
                    No devices installed.
                  </div>
                )}
                {!devicesLoading &&
                  !devicesError &&
                  selectedDevices.map((device) => (
                    <div
                      key={device._id || device.deviceSerial}
                      className="px-4 py-2 border-b border-gray-100 text-xs space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-gray-800 truncate">
                          {device.deviceSerial}
                        </span>
                        <span className="shrink-0 text-[10px] px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
                          {device.status || "Unknown"}
                        </span>
                      </div>
                      <div className="text-gray-400 truncate">
                        {device.email || "-"}
                      </div>
                      {device.carName && (
                        <div className="text-gray-400 truncate">
                          {device.carName}
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>

        {/* Map */}
        <div className="flex-1 min-h-0 md:min-h-[300px] rounded-lg overflow-hidden border border-gray-200 relative">
          <MapContainer center={US_CENTER} zoom={4} style={{ height: "100%", width: "100%" }}>
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            <FlyToController target={flyTarget} />
            {searchBoundary && (
              <GeoJSON
                key={areaFilter?.label}
                data={{ type: "Feature", geometry: searchBoundary, properties: {} }}
                style={{ color: "#2563eb", weight: 2, fillColor: "#3b82f6", fillOpacity: 0.15 }}
              />
            )}
            {searchPin && (
              <Marker position={[searchPin.lat, searchPin.lng]} icon={searchPinIcon}>
                <Popup>{areaFilter?.label}</Popup>
              </Marker>
            )}
            {mappedVisible.map((installer) => (
              <Marker
                key={installer.id}
                position={[installer.lat, installer.lng]}
                icon={installer.locationType === "approximate" ? approxIcon : exactIcon}
                ref={(el) => {
                  if (el) markerRefs.current[installer.id] = el;
                }}
                eventHandlers={{ click: () => setSelectedId(installer.id) }}
              >
                <Popup>
                  <div className="text-sm">
                    <div className="font-semibold">
                      {installer.fullName || "Unnamed installer"}
                    </div>
                    {installer.companyName && (
                      <div className="text-xs text-gray-500 mb-1">{installer.companyName}</div>
                    )}
                    {installer.phone && (
                      <div className="text-xs">
                        📞{" "}
                        <a href={`tel:${installer.phone}`} className="text-indigo-600">
                          {installer.phone}
                        </a>
                      </div>
                    )}
                    {installer.email && (
                      <div className="text-xs">
                        ✉️{" "}
                        <a href={`mailto:${installer.email}`} className="text-indigo-600">
                          {installer.email}
                        </a>
                      </div>
                    )}
                    {(installer.address ||
                      (installer.citiesServiced && installer.citiesServiced.length > 0)) && (
                      <div className="text-xs mt-1">
                        📍{" "}
                        {installer.address ||
                          `Services: ${installer.citiesServiced.join(", ")}`}
                      </div>
                    )}
                    <span
                      className={`inline-block mt-1.5 text-[10px] px-2 py-0.5 rounded-full ${
                        installer.locationType === "approximate"
                          ? "bg-orange-100 text-orange-700"
                          : "bg-indigo-100 text-indigo-700"
                      }`}
                    >
                      {installer.locationType === "approximate"
                        ? "Remote · approx. area"
                        : "Physical location"}
                    </span>
                  </div>
                </Popup>
              </Marker>
            ))}
          </MapContainer>

          <div className="absolute bottom-3 left-3 z-[1000] bg-white/95 border border-gray-200 rounded-md px-3 py-2 text-xs text-gray-600 shadow space-y-1">
            <div className="flex items-center gap-2">
              <span className="inline-block w-2.5 h-2.5 rounded-full bg-indigo-600" />
              Physical / address on file
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-block w-2.5 h-2.5 rounded-full bg-orange-500" />
              Remote installer (approx. service area)
            </div>
            {(searchBoundary || searchPin) && (
              <div className="flex items-center gap-2">
                <span className="inline-block w-2.5 h-2.5 rounded-sm bg-blue-500/30 border border-blue-600" />
                Searched {searchBoundary ? "area" : "address"}
              </div>
            )}
          </div>
        </div>
      </div>

      <Modal
        title="Edit Installer"
        open={!!editingInstaller}
        onCancel={handleCloseEdit}
        onOk={handleSaveEdit}
        okText="Save"
        okButtonProps={{ loading: savingEdit }}
        destroyOnClose
      >
        <Form form={editForm} layout="vertical" className="pt-2">
          <Form.Item label="Full Name" name="fullName">
            <Input />
          </Form.Item>
          <Form.Item label="Company Name" name="companyName">
            <Input />
          </Form.Item>
          <Form.Item
            label="Email"
            name="email"
            rules={[{ type: "email", message: "Enter a valid email" }]}
          >
            <Input />
          </Form.Item>
          <Form.Item label="Phone" name="phone">
            <Input />
          </Form.Item>
          <Form.Item label="Address" name="address">
            <Input />
          </Form.Item>
          <div className="grid grid-cols-2 gap-3">
            <Form.Item label="City" name="city">
              <Input />
            </Form.Item>
            <Form.Item label="State" name="state">
              <Input />
            </Form.Item>
          </div>
          <Form.Item label="Zip Code" name="zipCode">
            <Input />
          </Form.Item>
          <Form.Item
            label="Cities Serviced (comma-separated)"
            name="citiesServiced"
          >
            <Input placeholder="e.g. Houston, Katy, Sugar Land" />
          </Form.Item>
          <div className="flex gap-4">
            <Form.Item name="physicalLocation" valuePropName="checked" noStyle>
              <Checkbox>Physical shop</Checkbox>
            </Form.Item>
            <Form.Item name="remoteInstaller" valuePropName="checked" noStyle>
              <Checkbox>Remote installer</Checkbox>
            </Form.Item>
          </div>
        </Form>
      </Modal>
    </div>
  );
};

export default InstallerMap;
