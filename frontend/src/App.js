import React, { useState, useEffect, useCallback, useRef } from 'react';
import axios from 'axios';
import SearchPanel from './components/SearchPanel';
import ResultsTable from './components/ResultsTable';
import AlertsPanel from './components/AlertsPanel';
import IcoWatchlistPanel from './components/IcoWatchlistPanel';
import AuditTrailPanel from './components/AuditTrailPanel';
import Charts from './components/Charts';
import MapView from './components/MapView';
import { CAMERA_LOCATIONS, WORKSTATION_LOCATIONS, PATROL_ZONES } from './constants/locations';
import './App.css';

const ES_URL = process.env.REACT_APP_ES_URL || 'http://localhost:9200';

function resolveEventLocation(evt) {
  const d = evt.details || {};
  if (d.mobile_lat != null && d.mobile_lng != null) {
    return { lat: d.mobile_lat, lng: d.mobile_lng, label: d.patrol_zone || 'Mobile' };
  }
  if (d.camera_location && CAMERA_LOCATIONS[d.camera_location]) {
    const loc = CAMERA_LOCATIONS[d.camera_location];
    return { lat: loc.lat, lng: loc.lng, label: d.camera_location };
  }
  if (d.workstation_location && WORKSTATION_LOCATIONS[d.workstation_location]) {
    const loc = WORKSTATION_LOCATIONS[d.workstation_location];
    return { lat: loc.lat, lng: loc.lng, label: d.workstation_location };
  }
  if (d.patrol_zone && PATROL_ZONES[d.patrol_zone]) {
    const loc = PATROL_ZONES[d.patrol_zone];
    return { lat: loc.lat, lng: loc.lng, label: d.patrol_zone };
  }
  return null;
}

function resolveAlertLocation(alert) {
  if (alert.cameraLocation && CAMERA_LOCATIONS[alert.cameraLocation]) {
    const loc = CAMERA_LOCATIONS[alert.cameraLocation];
    return { lat: loc.lat, lng: loc.lng, label: alert.cameraLocation };
  }
  if (alert.workstationLocation && WORKSTATION_LOCATIONS[alert.workstationLocation]) {
    const loc = WORKSTATION_LOCATIONS[alert.workstationLocation];
    return { lat: loc.lat, lng: loc.lng, label: alert.workstationLocation };
  }
  return null;
}

function App() {
  const [results, setResults] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [totalHits, setTotalHits] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [systemFilter, setSystemFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [role, setRole] = useState('Admin'); // Admin or ICO
  const [chartData, setChartData] = useState({ timeline: [], systems: [], actions: [] });
  const [loading, setLoading] = useState(false);
  const [liveMode, setLiveMode] = useState(true);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [activeAlert, setActiveAlert] = useState(null);
  const [alertTypeFilter, setAlertTypeFilter] = useState('');
  const [alertTimeFilter, setAlertTimeFilter] = useState(null); // { from, to } for timeline dot clicks
  const [rightTab, setRightTab] = useState('alerts'); // 'alerts' or 'watchlists'
  const [analyticsView, setAnalyticsView] = useState('charts'); // 'charts' or 'map'
  const [cameraFilter, setCameraFilter] = useState('');
  const [workstationFilter, setWorkstationFilter] = useState('');
  const [mobileFilter, setMobileFilter] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(null);
  const [mapTarget, setMapTarget] = useState(null);
  const tableScrollRef = useRef(null);
  const pendingHighlight = useRef(null); // { userId, timestamp } to find after search

  const fetchAlerts = useCallback(async () => {
    try {
      const musts = [];
      if (alertTypeFilter) {
        musts.push({ term: { alertType: alertTypeFilter } });
      }
      if (alertTimeFilter) {
        musts.push({ range: { timestamp: { gte: alertTimeFilter.from, lt: alertTimeFilter.to } } });
      }
      if (!liveMode && dateFrom) {
        const rangeFilter = { range: { timestamp: {} } };
        rangeFilter.range.timestamp.gte = new Date(dateFrom).toISOString();
        if (dateTo) rangeFilter.range.timestamp.lte = new Date(dateTo).toISOString();
        musts.push(rangeFilter);
      }
      const alertQuery = musts.length > 0
        ? { bool: { must: musts } }
        : { match_all: {} };
      const res = await axios.post(`${ES_URL}/audit-alerts/_search`, {
        size: 50,
        sort: [{ timestamp: { order: 'desc' } }],
        query: alertQuery
      });
      if (res.data.hits) {
        setAlerts(res.data.hits.hits.map(h => h._source));
      }
    } catch (err) {
      console.error('Error fetching alerts:', err);
    }
  }, [alertTypeFilter, alertTimeFilter, liveMode, dateFrom, dateTo]);

  const fetchChartData = useCallback(async (userFilter) => {
    try {
      const filters = [];
      if (role === 'ICO') {
        filters.push({ terms: { system: ['DAS2', 'Siren'] } });
      }
      if (userFilter) {
        filters.push({ term: { userId: userFilter } });
      }
      if (!liveMode && dateFrom) {
        const rangeFilter = { range: { timestamp: {} } };
        rangeFilter.range.timestamp.gte = new Date(dateFrom).toISOString();
        if (dateTo) rangeFilter.range.timestamp.lte = new Date(dateTo).toISOString();
        filters.push(rangeFilter);
      }

      const query = filters.length > 0
        ? { bool: { must: filters } }
        : { match_all: {} };

      // Fetch events and alerts timelines in parallel
      const alertFilters = [];
      if (userFilter) {
        alertFilters.push({ term: { userId: userFilter } });
      }
      if (!liveMode && dateFrom) {
        const rangeFilter = { range: { timestamp: {} } };
        rangeFilter.range.timestamp.gte = new Date(dateFrom).toISOString();
        if (dateTo) rangeFilter.range.timestamp.lte = new Date(dateTo).toISOString();
        alertFilters.push(rangeFilter);
      }
      const alertQuery = alertFilters.length > 0
        ? { bool: { must: alertFilters } }
        : { match_all: {} };

      const [res, alertRes] = await Promise.all([
        axios.post(`${ES_URL}/unified-audit-logs/_search`, {
          size: 0,
          query,
          aggs: {
            timeline: {
              date_histogram: {
                field: 'timestamp',
                fixed_interval: '15m'
              }
            },
            by_system: {
              terms: { field: 'system', size: 10 }
            },
            by_action: {
              terms: { field: 'action', size: 10 }
            }
          }
        }),
        axios.post(`${ES_URL}/audit-alerts/_search`, {
          size: 0,
          query: alertQuery,
          aggs: {
            timeline: {
              date_histogram: {
                field: 'timestamp',
                fixed_interval: '15m'
              },
              aggs: {
                by_type: {
                  terms: { field: 'alertType', size: 10 }
                }
              }
            }
          }
        })
      ]);

      if (res.data.aggregations) {
        // Build alert counts keyed by timestamp
        const alertByTime = {};
        if (alertRes.data.aggregations) {
          alertRes.data.aggregations.timeline.buckets.forEach(b => {
            const types = {};
            let total = 0;
            (b.by_type?.buckets || []).forEach(tb => {
              types[tb.key] = tb.doc_count;
              total += tb.doc_count;
            });
            alertByTime[b.key] = { total, types };
          });
        }

        const timeline = res.data.aggregations.timeline.buckets.slice(-60).map(b => {
          const alertInfo = alertByTime[b.key] || { total: 0, types: {} };
          return {
            time: new Date(b.key_as_string).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            timeFrom: b.key_as_string,
            count: b.doc_count,
            alerts: alertInfo.total,
            vip: alertInfo.types['VIP_lookup'] || 0,
            volume: alertInfo.types['High_volume'] || 0,
            offHours: alertInfo.types['Off_hours'] || 0,
            sensitive: alertInfo.types['Sensitive_location'] || 0,
          };
        });

        setChartData({
          timeline,
          systems: res.data.aggregations.by_system.buckets.map(b => ({
            name: b.key, value: b.doc_count
          })),
          actions: res.data.aggregations.by_action.buckets.map(b => ({
            name: b.key, value: b.doc_count
          }))
        });
      }
    } catch (err) {
      console.error('Error fetching chart data:', err);
    }
  }, [role, liveMode, dateFrom, dateTo]);

  const search = useCallback(async (query, system, action, camFilter, wsFilter, mobFilter) => {
    setLoading(true);
    try {
      const musts = [];

      if (query) {
        musts.push({
          query_string: {
            query: `*${query}*`,
            fields: ['userId', 'resourceId', 'queryTerms', 'action', 'resourceType'],
            default_operator: 'AND'
          }
        });
      }

      if (system) {
        musts.push({ term: { system: system } });
      }

      if (action) {
        musts.push({ term: { action: action } });
      }

      if (camFilter) {
        musts.push({ term: { 'details.camera_location': camFilter } });
      }

      if (wsFilter) {
        musts.push({ term: { 'details.workstation_location': wsFilter } });
      }

      if (mobFilter) {
        musts.push({ term: { 'details.patrol_zone': mobFilter } });
      }

      // RBAC: ICO only sees DAS2 and Siren
      if (role === 'ICO') {
        musts.push({ terms: { system: ['DAS2', 'Siren'] } });
      }

      // Time range filter
      if (!liveMode && dateFrom) {
        const rangeFilter = { range: { timestamp: {} } };
        rangeFilter.range.timestamp.gte = new Date(dateFrom).toISOString();
        if (dateTo) rangeFilter.range.timestamp.lte = new Date(dateTo).toISOString();
        musts.push(rangeFilter);
      }

      const esQuery = musts.length > 0
        ? { bool: { must: musts } }
        : { match_all: {} };

      const res = await axios.post(`${ES_URL}/unified-audit-logs/_search`, {
        size: 100,
        sort: [{ timestamp: { order: 'desc' } }],
        query: esQuery
      });

      if (res.data.hits) {
        setResults(res.data.hits.hits.map(h => h._source));
        setTotalHits(res.data.hits.total.value);
      }

      // Audit-of-audit: log this search
      try {
        await axios.post(`${ES_URL}/audit-dashboard-queries/_doc`, {
          timestamp: new Date().toISOString(),
          role,
          actionType: 'search',
          queryTerms: query || '*',
          filters: { system: system || '', action: action || '' },
          resultCount: res.data.hits?.total?.value || 0
        });
      } catch (auditErr) {
        console.warn('Could not log query audit:', auditErr);
      }

    } catch (err) {
      console.error('Search error:', err);
    }
    setLoading(false);
  }, [role, liveMode, dateFrom, dateTo]);

  // Initial load and polling (only poll in live mode)
  useEffect(() => {
    search(searchQuery, systemFilter, actionFilter, cameraFilter, workstationFilter, mobileFilter);
    fetchAlerts();
    fetchChartData();

    if (liveMode) {
      const alertInterval = setInterval(fetchAlerts, 10000);
      const chartInterval = setInterval(fetchChartData, 15000);
      return () => {
        clearInterval(alertInterval);
        clearInterval(chartInterval);
      };
    }
  }, [liveMode, search, fetchAlerts, fetchChartData, searchQuery, systemFilter, actionFilter, cameraFilter, workstationFilter, mobileFilter]);

  // Scroll to and highlight a row after results load
  useEffect(() => {
    if (pendingHighlight.current && results.length > 0) {
      const target = pendingHighlight.current;
      const targetTime = new Date(target.timestamp).getTime();
      pendingHighlight.current = null;

      // Find closest event by timestamp for this user (alert time may differ slightly from event time)
      let bestIdx = -1;
      let bestDist = Infinity;
      results.forEach((evt, i) => {
        if (evt.userId !== target.userId) return;
        if (target.system && evt.system !== target.system) return;
        const dist = Math.abs(new Date(evt.timestamp).getTime() - targetTime);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      });

      if (bestIdx >= 0) {
        setHighlightedIndex(bestIdx);
        setTimeout(() => {
          const wrapper = tableScrollRef.current;
          if (wrapper) {
            const row = wrapper.querySelector(`tr[data-row-index="${bestIdx}"]`);
            if (row) {
              row.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
          }
        }, 100);
        setTimeout(() => setHighlightedIndex(null), 4000);
      }
    }
  }, [results]);

  const handleSearch = () => {
    setActiveAlert(null);
    setHighlightedIndex(null);
    search(searchQuery, systemFilter, actionFilter, cameraFilter, workstationFilter, mobileFilter);
    fetchChartData();
  };

  const handleUserClick = (userId) => {
    setSearchQuery(userId);
    setActiveAlert(null);
    setHighlightedIndex(null);
    search(userId, systemFilter, actionFilter, cameraFilter, workstationFilter, mobileFilter);
    fetchChartData(userId);
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    setActiveAlert(null);
    setHighlightedIndex(null);
    search('', systemFilter, actionFilter, cameraFilter, workstationFilter, mobileFilter);
    fetchChartData();
  };

  const handleAlertClick = (alert) => {
    setActiveAlert(alert);
    pendingHighlight.current = { userId: alert.userId, timestamp: alert.timestamp, system: alert.system };
    setSearchQuery(alert.userId);
    setSystemFilter(alert.system || '');
    setActionFilter('');
    search(alert.userId, alert.system || '', '', cameraFilter, workstationFilter, mobileFilter);
    fetchChartData(alert.userId);
    const loc = resolveAlertLocation(alert);
    if (loc) {
      setMapTarget(loc);
      setAnalyticsView('map');
    }
  };

  const handleClearFilter = () => {
    setActiveAlert(null);
    setAlertTimeFilter(null);
    setMapTarget(null);
    setSearchQuery('');
    setSystemFilter('');
    setActionFilter('');
    setCameraFilter('');
    setWorkstationFilter('');
    setMobileFilter('');
    search('', '', '', '', '', '');
    fetchChartData();
  };

  const handleCameraFilterChange = (cam) => {
    setCameraFilter(cam);
  };

  const handleWorkstationFilterChange = (ws) => {
    setWorkstationFilter(ws);
  };

  const handleMobileFilterChange = (zone) => {
    setMobileFilter(zone);
  };

  const handleRecordView = useCallback(async (record) => {
    const loc = resolveEventLocation(record);
    if (loc) {
      setMapTarget(loc);
      setAnalyticsView('map');
    }
    try {
      await axios.post(`${ES_URL}/audit-dashboard-queries/_doc`, {
        timestamp: new Date().toISOString(),
        role,
        actionType: 'view_record',
        viewedRecord: {
          userId: record.userId,
          system: record.system,
          action: record.action,
          resourceType: record.resourceType,
          resourceId: record.resourceId,
          recordTimestamp: record.timestamp
        }
      });
    } catch (err) {
      console.warn('Could not log record view:', err);
    }
  }, [role]);

  const handleTimelineDotClick = (bucketData) => {
    if (!bucketData || !bucketData.timeFrom || !bucketData.alerts) return;
    // 15-minute window
    const from = bucketData.timeFrom;
    const to = new Date(new Date(from).getTime() + 15 * 60 * 1000).toISOString();
    setAlertTimeFilter({ from, to, label: bucketData.time });
    setActiveAlert(null);
  };

  const handleClearTimeFilter = () => {
    setAlertTimeFilter(null);
  };

  const handleLiveModeToggle = () => {
    if (!liveMode) {
      // Switching to live mode: clear date range
      setDateFrom('');
      setDateTo('');
    }
    setLiveMode(!liveMode);
  };

  const handleDateApply = () => {
    search(searchQuery, systemFilter, actionFilter, cameraFilter, workstationFilter, mobileFilter);
    fetchAlerts();
    fetchChartData();
  };

  const handleSystemChartClick = (systemName) => {
    setSystemFilter(systemName);
    setActiveAlert(null);
  };

  const handleActionChartClick = (actionName) => {
    setActionFilter(actionName);
    setActiveAlert(null);
  };

  // Re-search when filters change
  const systemFilterRef = React.useRef(systemFilter);
  const actionFilterRef = React.useRef(actionFilter);
  const alertTypeFilterRef = React.useRef(alertTypeFilter);
  const alertTimeFilterRef = React.useRef(alertTimeFilter);
  const cameraFilterRef = React.useRef(cameraFilter);
  const workstationFilterRef = React.useRef(workstationFilter);
  const mobileFilterRef = React.useRef(mobileFilter);
  useEffect(() => {
    if (systemFilterRef.current !== systemFilter || actionFilterRef.current !== actionFilter
        || cameraFilterRef.current !== cameraFilter || workstationFilterRef.current !== workstationFilter
        || mobileFilterRef.current !== mobileFilter) {
      systemFilterRef.current = systemFilter;
      actionFilterRef.current = actionFilter;
      cameraFilterRef.current = cameraFilter;
      workstationFilterRef.current = workstationFilter;
      mobileFilterRef.current = mobileFilter;
      setActiveAlert(null);
      search(searchQuery, systemFilter, actionFilter, cameraFilter, workstationFilter, mobileFilter);
      fetchChartData();
    }
    if (alertTypeFilterRef.current !== alertTypeFilter) {
      alertTypeFilterRef.current = alertTypeFilter;
      fetchAlerts();
    }
    if (alertTimeFilterRef.current !== alertTimeFilter) {
      alertTimeFilterRef.current = alertTimeFilter;
      fetchAlerts();
    }
  }, [systemFilter, actionFilter, cameraFilter, workstationFilter, mobileFilter, alertTypeFilter, alertTimeFilter, searchQuery, search, fetchChartData, fetchAlerts]);

  const handleRoleToggle = () => {
    const newRole = role === 'Admin' ? 'ICO' : 'Admin';
    setRole(newRole);
  };

  // Re-search when role changes
  useEffect(() => {
    search(searchQuery, systemFilter, actionFilter, cameraFilter, workstationFilter, mobileFilter);
    fetchChartData();
    if (role !== 'ICO') setRightTab('alerts');
  }, [role, search, searchQuery, systemFilter, actionFilter, cameraFilter, workstationFilter, mobileFilter, fetchChartData]);

  return (
    <div className="app">
      <header className="header">
        <h1>Unified Audit Dashboard</h1>
        <div className="role-toggle">
          <span className="role-label">View:</span>
          <button
            className={`role-btn ${role === 'Admin' ? 'active' : ''}`}
            onClick={() => setRole('Admin')}
          >
            Admin
          </button>
          <button
            className={`role-btn ${role === 'ICO' ? 'active' : ''}`}
            onClick={() => setRole('ICO')}
          >
            ICO
          </button>
        </div>
      </header>

      <div className="main-content">
        <div className="left-panel">
          <SearchPanel
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            systemFilter={systemFilter}
            setSystemFilter={setSystemFilter}
            actionFilter={actionFilter}
            setActionFilter={setActionFilter}
            alertTypeFilter={alertTypeFilter}
            setAlertTypeFilter={setAlertTypeFilter}
            onSearch={handleSearch}
            role={role}
            liveMode={liveMode}
            onLiveModeToggle={handleLiveModeToggle}
            dateFrom={dateFrom}
            setDateFrom={setDateFrom}
            dateTo={dateTo}
            setDateTo={setDateTo}
            onDateApply={handleDateApply}
            onClearSearch={handleClearSearch}
          />

          {activeAlert && (
            <div className="active-filter-banner">
              <span>
                Filtering by alert: <strong>{activeAlert.alertType?.replace('_', ' ')}</strong> — User: <strong>{activeAlert.userId}</strong>
                {activeAlert.system && <> — System: <strong>{activeAlert.system}</strong></>}
              </span>
              <button onClick={handleClearFilter}>Clear Filter</button>
            </div>
          )}

          <div className="results-info">
            {totalHits} results {loading && '(loading...)'}
          </div>

          <ResultsTable results={results} highlightedIndex={highlightedIndex} tableScrollRef={tableScrollRef} onUserClick={handleUserClick} onRecordView={handleRecordView} />

          <div className="analytics-section">
            <div className="analytics-header">
              <h2>Analytics</h2>
              <div className="analytics-toggle">
                <button
                  className={`analytics-btn ${analyticsView === 'charts' ? 'active' : ''}`}
                  onClick={() => setAnalyticsView('charts')}
                >Charts</button>
                <button
                  className={`analytics-btn ${analyticsView === 'map' ? 'active' : ''}`}
                  onClick={() => setAnalyticsView('map')}
                >Map</button>
              </div>
            </div>

            {analyticsView === 'charts' ? (
              <Charts
                data={chartData}
                onDotClick={handleTimelineDotClick}
                onSystemClick={handleSystemChartClick}
                onActionClick={handleActionChartClick}
              />
            ) : (
              <MapView
                events={results}
                alerts={alerts}
                cameraFilter={cameraFilter}
                workstationFilter={workstationFilter}
                mobileFilter={mobileFilter}
                onCameraFilterChange={handleCameraFilterChange}
                onWorkstationFilterChange={handleWorkstationFilterChange}
                onMobileFilterChange={handleMobileFilterChange}
                mapTarget={mapTarget}
                onClearMapTarget={() => setMapTarget(null)}
              />
            )}
          </div>
        </div>

        <div className="right-panel">
          {role === 'ICO' && (
            <div className="right-panel-tabs">
              <button
                className={`right-tab-btn ${rightTab === 'alerts' ? 'active' : ''}`}
                onClick={() => setRightTab('alerts')}
              >Alerts</button>
              <button
                className={`right-tab-btn ${rightTab === 'watchlists' ? 'active' : ''}`}
                onClick={() => setRightTab('watchlists')}
              >Watchlists</button>
              <button
                className={`right-tab-btn ${rightTab === 'audit_trail' ? 'active' : ''}`}
                onClick={() => setRightTab('audit_trail')}
              >Audit Trail</button>
            </div>
          )}

          {rightTab === 'alerts' ? (
            <>
              {alertTimeFilter && (
                <div className="alert-time-banner">
                  <span>Showing alerts at <strong>{alertTimeFilter.label}</strong></span>
                  <button onClick={handleClearTimeFilter}>Show All</button>
                </div>
              )}
              <AlertsPanel alerts={alerts} onAlertClick={handleAlertClick} activeAlert={activeAlert} />
            </>
          ) : rightTab === 'watchlists' ? (
            <IcoWatchlistPanel esUrl={ES_URL} />
          ) : (
            <AuditTrailPanel esUrl={ES_URL} liveMode={liveMode} />
          )}
        </div>
      </div>
    </div>
  );
}

export default App;
