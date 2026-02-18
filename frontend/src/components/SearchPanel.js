import React from 'react';

const SYSTEMS_ALL = ['DAS1', 'DAS2', 'GenetecVMS', 'Siren'];
const SYSTEMS_ICO = ['DAS2', 'Siren'];

const ACTIONS = [
  'search_query', 'view_record', 'export_data', 'login', 'logout',
  'update_record', 'delete_record', 'view_camera', 'playback_video',
  'export_clip', 'ptz_control', 'search_alert', 'create_alert',
  'dismiss_alert', 'view_report'
];

const ALERT_TYPES = [
  { value: 'VIP_lookup', label: 'VIP Lookup' },
  { value: 'High_volume', label: 'High Volume' },
  { value: 'Off_hours', label: 'Off Hours' },
  { value: 'Sensitive_location', label: 'Sensitive Location' },
  { value: 'ICO_tagged', label: 'ICO Tagged' },
  { value: 'Watched_camera', label: 'Watched Camera' }
];

function SearchPanel({ searchQuery, setSearchQuery, systemFilter, setSystemFilter,
                        actionFilter, setActionFilter, alertTypeFilter, setAlertTypeFilter,
                        onSearch, role, liveMode, onLiveModeToggle, dateFrom, setDateFrom,
                        dateTo, setDateTo, onDateApply, onClearSearch }) {
  const systems = role === 'ICO' ? SYSTEMS_ICO : SYSTEMS_ALL;

  const handleKeyPress = (e) => {
    if (e.key === 'Enter') onSearch();
  };

  return (
    <div className="search-panel">
      <div className="search-bar">
        <div className="search-input-wrapper">
          <input
            type="text"
            placeholder="Search audit logs (user, resource, query terms...)"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyPress={handleKeyPress}
          />
          {searchQuery && (
            <button className="search-clear-btn" onClick={onClearSearch} title="Clear search">X</button>
          )}
        </div>
        <button onClick={onSearch}>Search</button>
      </div>
      <div className="filters">
        <select value={systemFilter} onChange={(e) => setSystemFilter(e.target.value)}>
          <option value="">All Systems</option>
          {systems.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={actionFilter} onChange={(e) => setActionFilter(e.target.value)}>
          <option value="">All Actions</option>
          {ACTIONS.map(a => <option key={a} value={a}>{a}</option>)}
        </select>
        <select value={alertTypeFilter} onChange={(e) => setAlertTypeFilter(e.target.value)} className="alert-type-filter">
          <option value="">All Anomaly Types</option>
          {ALERT_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
      </div>
      <div className="time-range-bar">
        <button
          className={`time-mode-btn ${liveMode ? 'active' : ''}`}
          onClick={onLiveModeToggle}
        >
          {liveMode ? 'LIVE' : 'CUSTOM'}
        </button>
        {!liveMode && (
          <>
            <label className="time-label">
              From
              <input
                type="datetime-local"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
              />
            </label>
            <label className="time-label">
              To
              <input
                type="datetime-local"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
              />
            </label>
            <button className="time-apply-btn" onClick={onDateApply}>Apply</button>
          </>
        )}
        {liveMode && (
          <span className="live-indicator">Auto-refreshing</span>
        )}
      </div>
    </div>
  );
}

export default SearchPanel;
