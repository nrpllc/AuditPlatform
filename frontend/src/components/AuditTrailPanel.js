import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';

function AuditTrailPanel({ esUrl, liveMode }) {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);

  const fetchEntries = useCallback(async () => {
    try {
      const res = await axios.post(`${esUrl}/audit-dashboard-queries/_search`, {
        size: 50,
        sort: [{ timestamp: { order: 'desc' } }],
        query: { match_all: {} }
      });
      if (res.data.hits) {
        setEntries(res.data.hits.hits.map(h => h._source));
      }
    } catch (err) {
      console.error('Error fetching audit trail:', err);
    }
    setLoading(false);
  }, [esUrl]);

  useEffect(() => {
    fetchEntries();
    if (liveMode) {
      const interval = setInterval(fetchEntries, 15000);
      return () => clearInterval(interval);
    }
  }, [fetchEntries, liveMode]);

  if (loading) {
    return (
      <div className="audit-trail-panel">
        <p style={{ color: '#64748b', textAlign: 'center', padding: 24 }}>Loading audit trail...</p>
      </div>
    );
  }

  return (
    <div className="audit-trail-panel">
      <h2>Dashboard Audit Trail</h2>
      <p className="audit-trail-subtitle">Who searched and viewed audit records</p>

      {entries.length === 0 ? (
        <div className="no-alerts">No audit trail entries yet.</div>
      ) : (
        <div className="audit-trail-list">
          {entries.map((entry, i) => (
            <div
              key={i}
              className={`audit-entry ${entry.actionType === 'search' ? 'audit-entry-search' : 'audit-entry-view'}`}
            >
              <div className="audit-entry-header">
                <span className={`audit-action-badge ${entry.actionType === 'search' ? 'badge-search' : 'badge-view'}`}>
                  {entry.actionType === 'search' ? 'SEARCH' : 'VIEW'}
                </span>
                <span className="audit-entry-time">
                  {entry.timestamp ? new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''}
                </span>
              </div>

              <div className="audit-entry-body">
                {entry.actionType === 'search' ? (
                  <>
                    <span className="audit-role-tag">{entry.role}</span> searched{' '}
                    <strong>"{entry.queryTerms || '*'}"</strong>
                    {entry.filters?.system && <> in <strong>{entry.filters.system}</strong></>}
                    {entry.filters?.action && <> ({entry.filters.action})</>}
                    {entry.resultCount != null && (
                      <span className="audit-result-count"> — {entry.resultCount} results</span>
                    )}
                  </>
                ) : (
                  <>
                    <span className="audit-role-tag">{entry.role}</span> viewed{' '}
                    <strong>{entry.viewedRecord?.system}/{entry.viewedRecord?.action}</strong>
                    {' '}by <strong>{entry.viewedRecord?.userId}</strong>
                    {entry.viewedRecord?.resourceId && (
                      <span className="audit-resource"> ({entry.viewedRecord.resourceId})</span>
                    )}
                  </>
                )}
              </div>

              <div className="audit-entry-date">
                {entry.timestamp ? new Date(entry.timestamp).toLocaleDateString() : ''}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default AuditTrailPanel;
