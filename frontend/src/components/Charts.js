import React from 'react';
import {
  ComposedChart, BarChart, Bar, Line, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Brush
} from 'recharts';

const COLORS = ['#3498db', '#2ecc71', '#e74c3c', '#f39c12', '#9b59b6',
                '#1abc9c', '#e67e22', '#34495e', '#16a085', '#c0392b'];

const ALERT_COLORS = {
  vip: '#ef4444',
  volume: '#f97316',
  offHours: '#eab308',
  sensitive: '#a855f7'
};

// Custom dot: show a colored ring on the line when alerts exist in that bucket
const AlertDot = (props) => {
  const { cx, cy, payload, onDotClick } = props;
  if (!payload || !payload.alerts || payload.alerts === 0) return null;

  // Pick color by dominant alert type
  const types = [
    { key: 'vip', val: payload.vip || 0 },
    { key: 'volume', val: payload.volume || 0 },
    { key: 'offHours', val: payload.offHours || 0 },
    { key: 'sensitive', val: payload.sensitive || 0 },
  ].filter(t => t.val > 0).sort((a, b) => b.val - a.val);

  if (types.length === 0) return null;

  const r = Math.min(4 + payload.alerts, 10);
  const color = ALERT_COLORS[types[0].key];

  return (
    <g style={{ cursor: 'pointer' }} onClick={() => onDotClick && onDotClick(payload)}>
      <circle cx={cx} cy={cy} r={r + 3} fill={color} opacity={0.15} />
      <circle cx={cx} cy={cy} r={r} fill={color} stroke="#fff" strokeWidth={1.5} opacity={0.85} />
      {payload.alerts > 1 && (
        <text x={cx} y={cy + 1} textAnchor="middle" fill="#fff" fontSize={8} fontWeight="bold" style={{ pointerEvents: 'none' }}>
          {payload.alerts}
        </text>
      )}
    </g>
  );
};

const TimelineTooltip = ({ active, payload, label }) => {
  if (!active || !payload || payload.length === 0) return null;
  const data = payload[0]?.payload;
  if (!data) return null;

  return (
    <div style={{
      backgroundColor: '#1f2937', border: '1px solid #374151',
      borderRadius: 6, padding: '8px 12px', color: '#fff', fontSize: 12
    }}>
      <div style={{ fontWeight: 600, marginBottom: 4 }}>{label}</div>
      <div><span style={{ color: '#3b82f6' }}>Events:</span> {data.count}</div>
      {data.alerts > 0 && (
        <div style={{ marginTop: 4, borderTop: '1px solid #374151', paddingTop: 4 }}>
          <div style={{ fontWeight: 600, color: '#fca5a5', marginBottom: 2 }}>
            Anomalies: {data.alerts}
          </div>
          {data.vip > 0 && <div style={{ color: '#ef4444' }}>VIP Lookup: {data.vip}</div>}
          {data.volume > 0 && <div style={{ color: '#f97316' }}>High Volume: {data.volume}</div>}
          {data.offHours > 0 && <div style={{ color: '#eab308' }}>Off Hours: {data.offHours}</div>}
          {data.sensitive > 0 && <div style={{ color: '#a855f7' }}>Sensitive Location: {data.sensitive}</div>}
        </div>
      )}
    </div>
  );
};

function Charts({ data, onDotClick, onSystemClick, onActionClick }) {
  const timelineData = data.timeline || [];

  return (
    <div className="charts-section">
      <div className="charts-grid">
        <div className="chart-card">
          <h3>Events & Anomalies Over Time</h3>
          <div className="chart-legend-custom">
            <span className="legend-item"><span className="legend-line" style={{ backgroundColor: '#3b82f6' }}></span> Events</span>
            <span className="legend-item"><span className="legend-dot" style={{ backgroundColor: '#ef4444' }}></span> VIP Lookup</span>
            <span className="legend-item"><span className="legend-dot" style={{ backgroundColor: '#f97316' }}></span> High Volume</span>
            <span className="legend-item"><span className="legend-dot" style={{ backgroundColor: '#eab308' }}></span> Off Hours</span>
            <span className="legend-item"><span className="legend-dot" style={{ backgroundColor: '#a855f7' }}></span> Sensitive Location</span>
          </div>
          {timelineData.length > 0 ? (
            <ResponsiveContainer width="100%" height={300}>
              <ComposedChart data={timelineData} margin={{ top: 10, right: 10, bottom: 0, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                <XAxis dataKey="time" stroke="#9ca3af" fontSize={10} interval="preserveStartEnd" />
                <YAxis stroke="#9ca3af" fontSize={11} />
                <Tooltip content={<TimelineTooltip />} />
                <Line
                  type="monotone"
                  dataKey="count"
                  stroke="#3b82f6"
                  strokeWidth={2}
                  dot={<AlertDot onDotClick={onDotClick} />}
                  activeDot={{ r: 5, fill: '#3b82f6', stroke: '#fff', strokeWidth: 2 }}
                />
                <Brush
                  dataKey="time"
                  height={24}
                  stroke="#3b82f6"
                  fill="#1e293b"
                  travellerWidth={8}
                  startIndex={Math.max(0, timelineData.length - 20)}
                >
                  <ComposedChart data={timelineData}>
                    <Line type="monotone" dataKey="count" stroke="#334155" strokeWidth={1} dot={false} />
                  </ComposedChart>
                </Brush>
              </ComposedChart>
            </ResponsiveContainer>
          ) : (
            <div className="no-chart-data">Waiting for data...</div>
          )}
        </div>

        <div className="chart-card">
          <h3>Events by System</h3>
          {data.systems.length > 0 ? (
            <ResponsiveContainer width="100%" height={250}>
              <PieChart>
                <Pie
                  data={data.systems}
                  cx="50%"
                  cy="50%"
                  outerRadius={80}
                  dataKey="value"
                  label={({ name, percent }) => `${name} (${(percent * 100).toFixed(0)}%)`}
                  style={{ cursor: 'pointer' }}
                  onClick={(entry) => onSystemClick && onSystemClick(entry.name)}
                >
                  {data.systems.map((_, i) => (
                    <Cell key={i} fill={COLORS[i % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{ backgroundColor: '#1f2937', border: '1px solid #374151', color: '#fff' }}
                />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <div className="no-chart-data">Waiting for data...</div>
          )}
        </div>

        <div className="chart-card">
          <h3>Events by Action</h3>
          {data.actions.length > 0 ? (
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={data.actions}>
                <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                <XAxis dataKey="name" stroke="#9ca3af" fontSize={10} angle={-30} textAnchor="end" height={60} />
                <YAxis stroke="#9ca3af" fontSize={11} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#1f2937', border: '1px solid #374151', color: '#fff' }}
                />
                <Bar
                  dataKey="value"
                  fill="#8b5cf6"
                  radius={[4, 4, 0, 0]}
                  style={{ cursor: 'pointer' }}
                  onClick={(entry) => onActionClick && onActionClick(entry.name)}
                />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="no-chart-data">Waiting for data...</div>
          )}
        </div>
      </div>
    </div>
  );
}

export default Charts;
