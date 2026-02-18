import React, { useMemo, useEffect, useRef } from 'react';
import { MapContainer, TileLayer, CircleMarker, Marker, Polyline, Popup, useMap, Tooltip } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { CAMERA_LOCATIONS, WORKSTATION_LOCATIONS, PATROL_ZONES } from '../constants/locations';

function triangleIcon(size, fillColor, strokeColor, strokeWidth, fillOpacity, pulseClass) {
  const s = size * 2;
  const pulse = pulseClass ? ` ${pulseClass}` : '';
  return L.divIcon({
    className: `triangle-marker-icon${pulse}`,
    html: `<svg width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">
      <polygon points="${s/2},2 ${s-2},${s-2} 2,${s-2}"
        fill="${fillColor}" fill-opacity="${fillOpacity}"
        stroke="${strokeColor}" stroke-width="${strokeWidth}"/>
    </svg>`,
    iconSize: [s, s],
    iconAnchor: [s / 2, s / 2],
  });
}

const NYC_CENTER = [40.7480, -73.9860];
const NYC_ZOOM = 12;

function MapController({ target }) {
  const map = useMap();
  const hasMoved = useRef(false);

  useEffect(() => {
    if (target) {
      // Delay ensures map container is fully laid out after conditional React render
      const timer = setTimeout(() => {
        map.invalidateSize();
        if (!hasMoved.current) {
          // First target after mount: instant position (no animation from default center)
          map.setView([target.lat, target.lng], 15);
          hasMoved.current = true;
        } else {
          // Subsequent targets: smooth fly animation
          map.flyTo([target.lat, target.lng], 15, { duration: 0.8 });
        }
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [map, target]);

  return null;
}

// Curved line between two points (simple quadratic bezier approximation)
function curvedPoints(from, to, segments = 20) {
  const midLat = (from[0] + to[0]) / 2;
  const midLng = (from[1] + to[1]) / 2;
  const dx = to[1] - from[1];
  const dy = to[0] - from[0];
  const dist = Math.sqrt(dx * dx + dy * dy);
  const offset = dist * 0.3;
  const controlLat = midLat + (dx / dist) * offset;
  const controlLng = midLng - (dy / dist) * offset;

  const points = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const lat = (1 - t) * (1 - t) * from[0] + 2 * (1 - t) * t * controlLat + t * t * to[0];
    const lng = (1 - t) * (1 - t) * from[1] + 2 * (1 - t) * t * controlLng + t * t * to[1];
    points.push([lat, lng]);
  }
  return points;
}

function MapView({ events, alerts, cameraFilter, workstationFilter, mobileFilter,
                   onCameraFilterChange, onWorkstationFilterChange, onMobileFilterChange,
                   mapTarget, onClearMapTarget }) {
  // Aggregate event data by location
  const { cameraCounts, workstationCounts, mobileCounts, connections, mobileConnections,
          cameraAnomalies, workstationAnomalies, cameraUsers, workstationUsers,
          mobileUsers, mobileEvents } = useMemo(() => {
    const cc = {};
    const wc = {};
    const mc = {};
    const conn = {};
    const mConn = {};
    const ca = {};
    const wa = {};
    const cu = {};
    const wu = {};
    const mu = {};
    const mobileEvts = [];

    (events || []).forEach(evt => {
      const ws = evt.details?.workstation_location;
      const cam = evt.details?.camera_location;
      const accessType = evt.details?.access_type;
      const patrolZone = evt.details?.patrol_zone;
      const mobileLat = evt.details?.mobile_lat;
      const mobileLng = evt.details?.mobile_lng;

      if (accessType === 'mobile' && patrolZone && mobileLat != null && mobileLng != null) {
        mc[patrolZone] = (mc[patrolZone] || 0) + 1;
        if (!mu[patrolZone]) mu[patrolZone] = new Set();
        mu[patrolZone].add(evt.userId);
        mobileEvts.push({ lat: mobileLat, lng: mobileLng, userId: evt.userId, patrolZone });

        if (cam && CAMERA_LOCATIONS[cam] && PATROL_ZONES[patrolZone]) {
          const key = `mobile::${patrolZone}::${cam}`;
          mConn[key] = (mConn[key] || 0) + 1;
        }
      }

      if (ws && WORKSTATION_LOCATIONS[ws]) {
        wc[ws] = (wc[ws] || 0) + 1;
        if (!wu[ws]) wu[ws] = new Set();
        wu[ws].add(evt.userId);
      }
      if (cam && CAMERA_LOCATIONS[cam]) {
        cc[cam] = (cc[cam] || 0) + 1;
        if (!cu[cam]) cu[cam] = new Set();
        cu[cam].add(evt.userId);
      }
      if (ws && cam && WORKSTATION_LOCATIONS[ws] && CAMERA_LOCATIONS[cam]) {
        const key = `${ws}::${cam}`;
        conn[key] = (conn[key] || 0) + 1;
      }
    });

    (alerts || []).forEach(alert => {
      if (alert.cameraLocation && CAMERA_LOCATIONS[alert.cameraLocation]) {
        ca[alert.cameraLocation] = (ca[alert.cameraLocation] || 0) + 1;
      }
      if (alert.workstationLocation && WORKSTATION_LOCATIONS[alert.workstationLocation]) {
        wa[alert.workstationLocation] = (wa[alert.workstationLocation] || 0) + 1;
      }
    });

    return {
      cameraCounts: cc,
      workstationCounts: wc,
      mobileCounts: mc,
      connections: conn,
      mobileConnections: mConn,
      cameraAnomalies: ca,
      workstationAnomalies: wa,
      cameraUsers: Object.fromEntries(Object.entries(cu).map(([k, v]) => [k, v.size])),
      workstationUsers: Object.fromEntries(Object.entries(wu).map(([k, v]) => [k, v.size])),
      mobileUsers: Object.fromEntries(Object.entries(mu).map(([k, v]) => [k, v.size])),
      mobileEvents: mobileEvts,
    };
  }, [events, alerts]);

  const maxConn = Math.max(1, ...Object.values(connections), ...Object.values(mobileConnections));

  return (
    <div className="map-view">
      {(cameraFilter || workstationFilter || mobileFilter || mapTarget) && (
        <div className="map-filter-pills">
          {cameraFilter && (
            <span className="map-pill camera-pill">
              Camera: {cameraFilter}
              <button onClick={() => onCameraFilterChange('')}>&times;</button>
            </span>
          )}
          {workstationFilter && (
            <span className="map-pill workstation-pill">
              Workstation: {workstationFilter}
              <button onClick={() => onWorkstationFilterChange('')}>&times;</button>
            </span>
          )}
          {mobileFilter && (
            <span className="map-pill mobile-pill">
              Patrol Zone: {mobileFilter}
              <button onClick={() => onMobileFilterChange('')}>&times;</button>
            </span>
          )}
          {mapTarget && (
            <span className="map-pill target-pill">
              Focused: {mapTarget.label}
              <button onClick={onClearMapTarget}>&times;</button>
            </span>
          )}
        </div>
      )}

      <MapContainer center={NYC_CENTER} zoom={NYC_ZOOM} className="map-container" zoomControl={true}>
        <MapController target={mapTarget} />
        <TileLayer
          attribution='&copy; <a href="https://carto.com/">CARTO</a>'
          url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
        />

        {/* Desktop connection lines: workstation -> camera */}
        {Object.entries(connections).map(([key, count]) => {
          const [ws, cam] = key.split('::');
          const from = WORKSTATION_LOCATIONS[ws];
          const to = CAMERA_LOCATIONS[cam];
          if (!from || !to) return null;
          const weight = 1 + (count / maxConn) * 4;
          const opacity = 0.2 + (count / maxConn) * 0.5;
          return (
            <Polyline
              key={key}
              positions={curvedPoints([from.lat, from.lng], [to.lat, to.lng])}
              pathOptions={{ color: '#6366f1', weight, opacity, dashArray: '6 4' }}
            />
          );
        })}

        {/* Mobile connection lines: patrol zone -> camera */}
        {Object.entries(mobileConnections).map(([key, count]) => {
          const parts = key.split('::');
          const zoneName = parts[1];
          const camName = parts[2];
          const from = PATROL_ZONES[zoneName];
          const to = CAMERA_LOCATIONS[camName];
          if (!from || !to) return null;
          const weight = 1 + (count / maxConn) * 4;
          const opacity = 0.2 + (count / maxConn) * 0.5;
          return (
            <Polyline
              key={key}
              positions={curvedPoints([from.lat, from.lng], [to.lat, to.lng])}
              pathOptions={{ color: '#22c55e', weight, opacity, dashArray: '4 6' }}
            />
          );
        })}

        {/* Mobile scatter dots (individual GPS jitter points) */}
        {mobileEvents.map((evt, i) => (
          <CircleMarker
            key={`mobile-dot-${i}`}
            center={[evt.lat, evt.lng]}
            radius={3}
            pathOptions={{
              color: '#22c55e',
              fillColor: '#22c55e',
              fillOpacity: 0.35,
              weight: 0,
            }}
          />
        ))}

        {/* Workstation markers (blue triangles — source) */}
        {Object.entries(WORKSTATION_LOCATIONS).map(([name, pos]) => {
          const count = workstationCounts[name] || 0;
          if (count === 0) return null;
          const anomalyCount = workstationAnomalies[name] || 0;
          const users = workstationUsers[name] || 0;
          const hasAnomaly = anomalyCount > 0;
          const isActive = workstationFilter === name;
          const size = 8 + Math.min(count / 3, 12);
          const fillColor = hasAnomaly ? '#ef4444' : '#3b82f6';
          const strokeColor = hasAnomaly ? '#ef4444' : (isActive ? '#60a5fa' : '#3b82f6');
          const icon = triangleIcon(size, fillColor, strokeColor, isActive ? 3 : 2,
            isActive ? 0.9 : 0.6, hasAnomaly ? 'marker-pulse' : '');
          return (
            <Marker
              key={`ws-${name}`}
              position={[pos.lat, pos.lng]}
              icon={icon}
              eventHandlers={{ click: () => onWorkstationFilterChange(isActive ? '' : name) }}
            >
              <Popup className="dark-popup">
                <div className="popup-content">
                  <div className="popup-title">{name}</div>
                  <div className="popup-type">Workstation / Precinct</div>
                  <div className="popup-stat"><span>Events:</span> {count}</div>
                  <div className="popup-stat"><span>Active Users:</span> {users}</div>
                  {anomalyCount > 0 && (
                    <div className="popup-stat anomaly"><span>Anomalies:</span> {anomalyCount}</div>
                  )}
                </div>
              </Popup>
            </Marker>
          );
        })}

        {/* Camera markers (purple circles — target) */}
        {Object.entries(CAMERA_LOCATIONS).map(([name, pos]) => {
          const count = cameraCounts[name] || 0;
          if (count === 0) return null;
          const anomalyCount = cameraAnomalies[name] || 0;
          const users = cameraUsers[name] || 0;
          const hasAnomaly = anomalyCount > 0;
          const isActive = cameraFilter === name;
          const radius = 7 + Math.min(count / 3, 10);
          return (
            <CircleMarker
              key={`cam-${name}`}
              center={[pos.lat, pos.lng]}
              radius={radius}
              pathOptions={{
                color: hasAnomaly ? '#ef4444' : (isActive ? '#c084fc' : '#8b5cf6'),
                fillColor: hasAnomaly ? '#ef4444' : '#8b5cf6',
                fillOpacity: isActive ? 0.9 : 0.6,
                weight: isActive ? 3 : 2,
                className: hasAnomaly ? 'marker-pulse' : '',
              }}
              eventHandlers={{ click: () => onCameraFilterChange(isActive ? '' : name) }}
            >
              <Popup className="dark-popup">
                <div className="popup-content">
                  <div className="popup-title">{name}</div>
                  <div className="popup-type">Camera Location</div>
                  <div className="popup-stat"><span>Events:</span> {count}</div>
                  <div className="popup-stat"><span>Active Users:</span> {users}</div>
                  {anomalyCount > 0 && (
                    <div className="popup-stat anomaly"><span>Anomalies:</span> {anomalyCount}</div>
                  )}
                </div>
              </Popup>
            </CircleMarker>
          );
        })}

        {/* Mobile patrol zone markers (green triangles — source) */}
        {Object.entries(PATROL_ZONES).map(([name, pos]) => {
          const count = mobileCounts[name] || 0;
          if (count === 0) return null;
          const users = mobileUsers[name] || 0;
          const isActive = mobileFilter === name;
          const size = 8 + Math.min(count / 3, 12);
          const fillColor = '#22c55e';
          const strokeColor = isActive ? '#4ade80' : '#22c55e';
          const icon = triangleIcon(size, fillColor, strokeColor, isActive ? 3 : 2,
            isActive ? 0.9 : 0.6, '');
          return (
            <Marker
              key={`mobile-${name}`}
              position={[pos.lat, pos.lng]}
              icon={icon}
              eventHandlers={{ click: () => onMobileFilterChange(isActive ? '' : name) }}
            >
              <Popup className="dark-popup">
                <div className="popup-content">
                  <div className="popup-title">{name}</div>
                  <div className="popup-type">Mobile Patrol Zone</div>
                  <div className="popup-stat"><span>Events:</span> {count}</div>
                  <div className="popup-stat"><span>Active Officers:</span> {users}</div>
                </div>
              </Popup>
            </Marker>
          );
        })}
        {/* Highlight circle for zoomed event/alert */}
        {mapTarget && (
          <CircleMarker
            center={[mapTarget.lat, mapTarget.lng]}
            radius={28}
            pathOptions={{
              color: '#eab308',
              fillColor: '#eab308',
              fillOpacity: 0.1,
              weight: 3,
              dashArray: '8 6',
              className: 'map-highlight-circle',
            }}
          >
            <Tooltip direction="top" permanent offset={[0, -20]} className="highlight-tooltip">
              {mapTarget.label}
            </Tooltip>
          </CircleMarker>
        )}
      </MapContainer>

      <div className="map-legend">
        <span className="map-legend-item">
          <span className="map-legend-triangle" style={{ borderBottomColor: '#3b82f6' }}></span>
          Workstation
        </span>
        <span className="map-legend-item">
          <span className="map-legend-circle" style={{ background: '#8b5cf6' }}></span>
          Camera
        </span>
        <span className="map-legend-item">
          <span className="map-legend-triangle" style={{ borderBottomColor: '#22c55e' }}></span>
          Mobile
        </span>
        <span className="map-legend-item">
          <span className="map-legend-circle pulse-legend" style={{ background: '#ef4444' }}></span>
          Anomaly
        </span>
        <span className="map-legend-item">
          <span className="map-legend-line"></span>
          Activity Link
        </span>
      </div>
    </div>
  );
}

export default MapView;
