import React from 'react';

const ALERT_COLORS = {
  VIP_lookup: '#e74c3c',
  High_volume: '#e67e22',
  Off_hours: '#f39c12',
  Sensitive_location: '#9b59b6',
  ICO_tagged: '#14b8a6',
  Watched_camera: '#ec4899'
};

const ALERT_ICONS = {
  VIP_lookup: '!!',
  High_volume: '>>',
  Off_hours: '**',
  Sensitive_location: '@@',
  ICO_tagged: 'IC',
  Watched_camera: '[]'
};

function AlertsPanel({ alerts, onAlertClick, activeAlert }) {
  return (
    <div className="alerts-panel">
      <h2>Alerts ({alerts.length})</h2>
      {alerts.length === 0 ? (
        <div className="no-alerts">No alerts yet.</div>
      ) : (
        <div className="alerts-list">
          {alerts.map((alert, i) => (
            <div
              key={i}
              className={`alert-card ${activeAlert === alert ? 'alert-active' : ''}`}
              style={{ borderLeftColor: ALERT_COLORS[alert.alertType] || '#95a5a6', cursor: 'pointer' }}
              onClick={() => onAlertClick(alert)}
            >
              <div className="alert-header">
                <span
                  className="alert-type"
                  style={{ backgroundColor: ALERT_COLORS[alert.alertType] || '#95a5a6' }}
                >
                  {ALERT_ICONS[alert.alertType] || '!'} {alert.alertType?.replace('_', ' ')}
                </span>
                <span className="alert-time">
                  {new Date(alert.timestamp).toLocaleTimeString()}
                </span>
              </div>
              <div className="alert-description">{alert.description}</div>
              <div className="alert-meta">
                <span>User: {alert.userId}</span>
                <span>System: {alert.system}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default AlertsPanel;
