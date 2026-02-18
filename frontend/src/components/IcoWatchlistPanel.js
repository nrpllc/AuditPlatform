import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';

const LABELS = {
  vip_name: 'VIP Names',
  sensitive_location: 'Sensitive Locations',
  camera: 'Watched Cameras'
};

const PLACEHOLDERS = {
  vip_name: 'Enter VIP name (e.g., Cuomo)',
  sensitive_location: 'Enter location (e.g., brooklyn bridge)',
  camera: 'Enter camera ID (e.g., Camera#101)'
};

const SECTION_COLORS = {
  vip_name: '#ef4444',
  sensitive_location: '#a855f7',
  camera: '#f97316'
};

function IcoWatchlistPanel({ esUrl }) {
  const [watchlists, setWatchlists] = useState({
    vip_name: [],
    sensitive_location: [],
    camera: []
  });
  const [newValues, setNewValues] = useState({
    vip_name: '',
    sensitive_location: '',
    camera: ''
  });
  const [loading, setLoading] = useState(true);

  const fetchWatchlists = useCallback(async () => {
    try {
      const res = await axios.post(`${esUrl}/ico-watchlists/_search`, {
        size: 500,
        sort: [{ addedAt: { order: 'desc' } }],
        query: { match_all: {} }
      });
      const grouped = { vip_name: [], sensitive_location: [], camera: [] };
      if (res.data.hits) {
        res.data.hits.hits.forEach(hit => {
          const entry = { id: hit._id, ...hit._source };
          if (grouped[entry.type]) {
            grouped[entry.type].push(entry);
          }
        });
      }
      setWatchlists(grouped);
    } catch (err) {
      console.error('Error fetching watchlists:', err);
    }
    setLoading(false);
  }, [esUrl]);

  useEffect(() => {
    fetchWatchlists();
  }, [fetchWatchlists]);

  const handleAdd = async (type) => {
    const value = newValues[type].trim();
    if (!value) return;

    try {
      // Add to watchlist
      await axios.post(`${esUrl}/ico-watchlists/_doc`, {
        type,
        value,
        addedBy: 'ICO_user',
        addedAt: new Date().toISOString()
      });

      // Log to audit trail
      await axios.post(`${esUrl}/ico-audit-trail/_doc`, {
        timestamp: new Date().toISOString(),
        action: 'add',
        watchlistType: type,
        value,
        performedBy: 'ICO_user',
        alertType: 'ICO_tagged'
      });

      // Refresh for immediate consistency
      await axios.post(`${esUrl}/ico-watchlists/_refresh`);

      setNewValues(prev => ({ ...prev, [type]: '' }));
      fetchWatchlists();
    } catch (err) {
      console.error('Error adding watchlist item:', err);
    }
  };

  const handleDelete = async (type, item) => {
    try {
      // Delete from watchlist
      await axios.delete(`${esUrl}/ico-watchlists/_doc/${item.id}`);

      // Log to audit trail
      await axios.post(`${esUrl}/ico-audit-trail/_doc`, {
        timestamp: new Date().toISOString(),
        action: 'delete',
        watchlistType: type,
        value: item.value,
        performedBy: 'ICO_user',
        alertType: 'ICO_tagged'
      });

      // Refresh and reload
      await axios.post(`${esUrl}/ico-watchlists/_refresh`);
      fetchWatchlists();
    } catch (err) {
      console.error('Error deleting watchlist item:', err);
    }
  };

  if (loading) {
    return <div className="ico-watchlist-panel"><p style={{ color: '#64748b', textAlign: 'center', padding: 24 }}>Loading watchlists...</p></div>;
  }

  return (
    <div className="ico-watchlist-panel">
      <h2>ICO Watchlist Management</h2>

      {['vip_name', 'sensitive_location', 'camera'].map(type => (
        <div key={type} className="watchlist-section">
          <h3 className="watchlist-section-header">
            <span className="watchlist-section-dot" style={{ backgroundColor: SECTION_COLORS[type] }}></span>
            {LABELS[type]}
            <span className="watchlist-count">{watchlists[type].length}</span>
          </h3>

          <div className="watchlist-add-row">
            <input
              type="text"
              placeholder={PLACEHOLDERS[type]}
              value={newValues[type]}
              onChange={e => setNewValues(prev => ({ ...prev, [type]: e.target.value }))}
              onKeyPress={e => e.key === 'Enter' && handleAdd(type)}
            />
            <button onClick={() => handleAdd(type)}>Add</button>
          </div>

          <div className="watchlist-items">
            {watchlists[type].length === 0 ? (
              <div className="watchlist-empty">No items</div>
            ) : (
              watchlists[type].map(item => (
                <div key={item.id} className="watchlist-item">
                  <span className="watchlist-item-value">{item.value}</span>
                  <span className="watchlist-item-meta">
                    {item.addedBy} - {new Date(item.addedAt).toLocaleDateString()}
                  </span>
                  <button
                    className="watchlist-delete-btn"
                    onClick={() => handleDelete(type, item)}
                    title="Remove from watchlist"
                  >X</button>
                </div>
              ))
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

export default IcoWatchlistPanel;
