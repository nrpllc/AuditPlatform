import React, { useState } from 'react';

function ResultsTable({ results, highlightedIndex, tableScrollRef, onUserClick, onRecordView }) {
  const [viewedRow, setViewedRow] = useState(null);

  const handleRowClick = (evt, i) => {
    if (onRecordView) {
      onRecordView(evt);
      setViewedRow(i);
      setTimeout(() => setViewedRow(null), 1200);
    }
  };

  if (results.length === 0) {
    return <div className="no-results">No audit events found.</div>;
  }

  return (
    <div className="results-table-wrapper" ref={tableScrollRef}>
      <table className="results-table">
        <thead>
          <tr>
            <th>Timestamp</th>
            <th>User</th>
            <th>Role</th>
            <th>System</th>
            <th>Action</th>
            <th>Resource Type</th>
            <th>Resource ID</th>
            <th>Query Terms</th>
          </tr>
        </thead>
        <tbody>
          {results.map((evt, i) => (
            <tr
              key={i}
              data-row-index={i}
              className={`${evt.queryTerms ? 'has-query' : ''} ${i === highlightedIndex ? 'highlight-row' : ''} ${i === viewedRow ? 'view-flash' : ''}`}
              onClick={() => handleRowClick(evt, i)}
              style={{ cursor: 'pointer' }}
            >
              <td>{new Date(evt.timestamp).toLocaleString()}</td>
              <td>
                <span className="user-link" onClick={(e) => { e.stopPropagation(); onUserClick && onUserClick(evt.userId); }}>
                  {evt.userId}
                </span>
              </td>
              <td><span className={`role-badge role-${evt.userRole?.toLowerCase()}`}>{evt.userRole}</span></td>
              <td><span className={`system-badge system-${evt.system?.toLowerCase()}`}>{evt.system}</span></td>
              <td>{evt.action}</td>
              <td>{evt.resourceType}</td>
              <td className="resource-id">{evt.resourceId}</td>
              <td>{evt.queryTerms || '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default ResultsTable;
