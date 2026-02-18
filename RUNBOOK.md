z# AuditPlatform Runbook

## 1. Platform Overview

AuditPlatform is a proof-of-concept unified auditing system that monitors user activity across multiple law enforcement data systems. It ingests audit events in real-time, detects anomalous behavior, and surfaces findings through an interactive dashboard.

### Purpose
- Provide a single pane of glass for audit events across DAS1, DAS2, GenetecVMS, and Siren
- Detect anomalous access patterns (VIP lookups, volume spikes, off-hours access, sensitive locations)
- Support oversight workflows with role-based views for Admin and ICO (Internal Compliance Officer)
- Maintain an audit-of-audit trail — every dashboard search and record view is itself logged

### Roles

| Role | Access | Capabilities |
|------|--------|--------------|
| **Admin** | All 4 systems (DAS1, DAS2, GenetecVMS, Siren) | Search events, view alerts, view analytics/map |
| **ICO** | DAS2 and Siren only | Search events, view alerts, manage watchlists, view audit trail |

---

## 2. Architecture

```
┌──────────────────────────────────────────────────────────────────────────┐
│                         Docker Network: internal                         │
│                                                                          │
│  ┌─────────────┐     ┌──────────────────┐     ┌──────────────────────┐  │
│  │  Zookeeper   │────▶│      Kafka       │◀────│   audit-producer     │  │
│  │  :2181       │     │  :9092           │     │   (C# .NET 7)        │  │
│  └─────────────┘     │  unified-audit   │     │   Generates events   │  │
│                       │  topic           │     │   300-800ms interval │  │
│                       └────────┬─────────┘     └──────────────────────┘  │
│                                │                                         │
│                    ┌───────────┴───────────┐                             │
│                    │                       │                              │
│                    ▼                       ▼                              │
│  ┌──────────────────────┐   ┌──────────────────────┐                    │
│  │   audit-consumer     │   │   audit-anomaly      │                    │
│  │   (C# .NET 7)        │   │   (C# .NET 7)        │                    │
│  │   Group:              │   │   Group:              │                    │
│  │   audit-indexer-group │   │   audit-anomaly-group │                    │
│  └──────────┬───────────┘   └──────────┬───────────┘                    │
│             │                          │                                 │
│             │  Index events            │  Index alerts                   │
│             ▼                          ▼                                 │
│  ┌──────────────────────────────────────────────┐    ┌───────────────┐  │
│  │              Elasticsearch :9200              │    │  Kibana :5601 │  │
│  │                                               │◀───│               │  │
│  │  unified-audit-logs    audit-alerts           │    └───────────────┘  │
│  │  ico-watchlists        ico-audit-trail        │                       │
│  │  audit-dashboard-queries                      │                       │
│  └──────────────────────┬───────────────────────┘                       │
│                          │                                               │
│                          │  Direct ES queries (CORS)                     │
│                          ▼                                               │
│  ┌──────────────────────────────────────────────┐                       │
│  │           frontend :3000 (Nginx)              │                       │
│  │           React 18 + Recharts                 │                       │
│  └──────────────────────────────────────────────┘                       │
│                                                                          │
└──────────────────────────────────────────────────────────────────────────┘
```

### Data Flow
1. **Producer** generates synthetic audit events and publishes to Kafka topic `unified-audit`
2. **Consumer** (group `audit-indexer-group`) reads events and indexes to `unified-audit-logs` in ES
3. **Anomaly** (group `audit-anomaly-group`) reads the same events, applies 5 detection rules, and writes alerts to `audit-alerts`
4. **Frontend** queries ES directly via CORS for events, alerts, charts, and watchlist management
5. Dashboard searches and record views are logged to `audit-dashboard-queries`

---

## 3. Component Details

### Zookeeper
- **Image:** `confluentinc/cp-zookeeper:7.4.0`
- **Port:** 2181 (internal only)
- **Purpose:** Kafka cluster coordination
- **Env:** `ZOOKEEPER_CLIENT_PORT=2181`, `ZOOKEEPER_TICK_TIME=2000`

### Kafka
- **Image:** `confluentinc/cp-kafka:7.4.0`
- **Port:** 9092
- **Purpose:** Event streaming backbone
- **Topic:** `unified-audit` (auto-created)
- **Key Env:**
  - `KAFKA_ZOOKEEPER_CONNECT=zookeeper:2181`
  - `KAFKA_ADVERTISED_LISTENERS=PLAINTEXT://kafka:9092`
  - `KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR=1`
  - `KAFKA_AUTO_CREATE_TOPICS_ENABLE=true`

### Elasticsearch
- **Image:** `docker.elastic.co/elasticsearch/elasticsearch:8.9.0`
- **Port:** 9200
- **Purpose:** Event storage, full-text search, aggregations
- **Mode:** Single-node, security disabled
- **Key Env:**
  - `discovery.type=single-node`
  - `xpack.security.enabled=false`
  - `http.cors.enabled=true`
  - `http.cors.allow-origin='"*"'` (nested quotes required — see Gotchas)
  - `ES_JAVA_OPTS=-Xms512m -Xmx512m`

### Kibana
- **Image:** `docker.elastic.co/kibana/kibana:8.9.0`
- **Port:** 5601
- **Purpose:** ES visualization and dev tools
- **Env:** `ELASTICSEARCH_HOSTS=http://elasticsearch:9200`

### Producer (C# .NET 7)
- **Purpose:** Generates realistic synthetic audit events
- **Startup Delay:** 25 seconds (waits for Consumer to create ES index)
- **Env:** `KAFKA_BROKER=kafka:9092`
- **Event Rate:** 300–800ms between events, 5% chance of burst (20–80ms)
- **Systems:** DAS1, DAS2, GenetecVMS, Siren
- **Users:** Officer123, Officer456, Officer789, DetSmith, DetJones, SgtWilson, LtGarcia, AdminUser01, AnalystKim, AnalystPatel
- **Roles:** Patrol, Detective, Sergeant, Lieutenant, Admin, Analyst
- **Mobile/Desktop:** 50% chance mobile — adds patrol_zone + GPS coordinates (±0.006 jitter); desktop adds workstation_location
- **VIP Mentions:** 10% of search queries mention a VIP name (Trump, Biden, Adams, Hochul)
- **Off-Hours:** 5% of events get timestamps in the 2am–5am UTC window

### Consumer (C# .NET 7)
- **Purpose:** Reads from Kafka and indexes events into ES
- **Startup Delay:** 20 seconds
- **Consumer Group:** `audit-indexer-group`
- **Target Index:** `unified-audit-logs`
- **Env:** `KAFKA_BROKER=kafka:9092`, `ES_HOST=http://elasticsearch:9200`
- **JsonElement Handling:** Converts `System.Text.Json.JsonElement` values in the `Details` dictionary to primitives (string, int64, double, bool) because NEST/Newtonsoft cannot serialize them directly

### Anomaly Detection (C# .NET 7)
- **Purpose:** Real-time anomaly detection with 5 rules
- **Startup Delay:** 25 seconds
- **Consumer Group:** `audit-anomaly-group`
- **Env:** `KAFKA_BROKER=kafka:9092`, `ES_HOST=http://elasticsearch:9200`, `VIP_LIST=Trump;Biden;Adams;Hochul`
- **Creates Indices:** `audit-alerts`, `ico-watchlists`, `ico-audit-trail`, `audit-dashboard-queries`
- **Watchlist Refresh:** Every 30 seconds from `ico-watchlists` index
- **Seeds:** VIP names from `VIP_LIST` env var; sensitive locations: "city hall", "wall street"

### Frontend (React 18 + Nginx)
- **Purpose:** Interactive audit dashboard with role-based views
- **Build:** Multi-stage Docker (node:18-alpine → nginx:alpine)
- **Port:** 3000 (host) → 80 (container)
- **Env:** `REACT_APP_ES_URL` (defaults to `http://localhost:9200`)
- **ES Access:** Direct browser-to-ES queries via CORS
- **Live Mode:** Auto-polls alerts every 10s, charts every 15s
- **7 Components:** App, SearchPanel, ResultsTable, Charts, AlertsPanel, IcoWatchlistPanel, AuditTrailPanel, MapView

---

## 4. Data Models

### AuditEvent
```
Timestamp        DateTime       Event time
UserId           string         e.g. "Officer123"
UserRole         string         e.g. "Patrol"
System           string         DAS1 | DAS2 | GenetecVMS | Siren
Action           string         e.g. "search_query", "view_camera"
ResourceType     string         e.g. "person_record", "camera_feed"
ResourceId       string         Resource identifier
QueryTerms       string?        Search terms (nullable)
Details          Dictionary?    Flexible key-value metadata:
  - camera_location       string    Camera location name
  - workstation_location  string    Precinct/workstation name
  - duration_seconds      int       Video playback duration
  - access_type           string    "mobile" | "desktop"
  - patrol_zone           string    Patrol zone name
  - mobile_lat            double    GPS latitude
  - mobile_lng            double    GPS longitude
```

### Alert
```
Timestamp            DateTime    When the alert fired
AlertType            string      VIP_lookup | High_volume | Off_hours |
                                 Sensitive_location | Watched_camera | ICO_tagged
UserId               string      User who triggered the alert
System               string      Source system
Description          string      Human-readable alert description
CameraLocation       string?     Camera location (if applicable)
WorkstationLocation  string?     Workstation location (if applicable)
```

### WatchlistItem
```
Type       string      "vip_name" | "sensitive_location" | "camera"
Value      string      The watchlisted value
AddedBy    string      Who added it (e.g. "ICO_user", "system_seed")
AddedAt    DateTime    When it was added
```

---

## 5. Elasticsearch Indices

### `unified-audit-logs`
- **Created by:** Consumer (on startup)
- **Purpose:** All audit events from all systems
- **Key mappings:** timestamp (date), userId/userRole/system/action/resourceType/resourceId (keyword), queryTerms (text), details.* (keyword/integer/double)

### `audit-alerts`
- **Created by:** Anomaly (on startup)
- **Purpose:** Anomaly detection alerts
- **Key mappings:** timestamp (date), alertType/userId/system (keyword), description (text), cameraLocation/workstationLocation (keyword)

### `ico-watchlists`
- **Created by:** Anomaly (on startup)
- **Purpose:** ICO-managed watchlists (VIP names, sensitive locations, cameras)
- **Key mappings:** type/value/addedBy (keyword), addedAt (date)
- **Seeded with:** VIP names from env var, sensitive locations (city hall, wall street)

### `ico-audit-trail`
- **Created by:** Anomaly (on startup)
- **Purpose:** Audit trail of ICO watchlist management actions
- **Key mappings:** timestamp (date), action (keyword: add/delete), watchlistType/value/performedBy/alertType (keyword)

### `audit-dashboard-queries`
- **Created by:** Anomaly (on startup)
- **Purpose:** Audit-of-audit — logs every dashboard search and record view
- **Key mappings:** timestamp (date), role/actionType (keyword), queryTerms (text), filters.system/filters.action (keyword), resultCount (integer), viewedRecord.* (keyword/date)

---

## 6. Kafka Topics

### `unified-audit`
- **Created:** Auto-created by Kafka (`KAFKA_AUTO_CREATE_TOPICS_ENABLE=true`)
- **Producers:** audit-producer
- **Consumers:**
  - `audit-indexer-group` (Consumer — indexes to ES)
  - `audit-anomaly-group` (Anomaly — runs detection rules)
- **Format:** JSON-serialized AuditEvent
- **Key:** null (round-robin partitioning)

Both consumer groups read the full stream independently — each message is processed by both the indexer and the anomaly detector.

---

## 7. Anomaly Detection Rules

| # | Rule | Trigger | Threshold | Scope |
|---|------|---------|-----------|-------|
| 1 | **VIP_lookup** | `queryTerms` or `resourceId` contains a VIP name | Every match | All systems |
| 2 | **High_volume** | Per-user event count in 1-minute window | 50 events/min | All systems |
| 3 | **Off_hours** | Event timestamp hour < 6 or > 22 UTC | Every match | All systems |
| 4 | **Sensitive_location** | `details.camera_location` matches watchlist | Every match | GenetecVMS only |
| 5 | **Watched_camera** | `resourceId` matches watched camera ID | Every match | GenetecVMS only |

### Rule Details

**VIP_lookup:** Case-insensitive substring match against dynamically-loaded VIP names from `ico-watchlists`. Initial list: Trump, Biden, Adams, Hochul.

**High_volume:** Maintains a per-user sliding window. Counts events in the last 60 seconds. Fires when count reaches exactly 50. Window resets after 60 seconds.

**Off_hours:** Checks `event.Timestamp.Hour`. Hours before 6 or after 22 UTC are flagged. Alert includes access_type and location context.

**Sensitive_location:** Only triggers for `system == "GenetecVMS"`. Checks `details.camera_location` against the sensitive locations watchlist. Initial list: "city hall", "wall street".

**Watched_camera:** Only triggers for `system == "GenetecVMS"`. Checks `resourceId` against watched camera IDs from the watchlist. Initially empty — cameras must be added by ICO.

All watchlists refresh from the `ico-watchlists` ES index every 30 seconds (max 1000 items per type).

---

## 8. Frontend Architecture

### Component Tree
```
App
├── SearchPanel          Search/filter controls, role selector, time mode
├── ResultsTable         Audit event results with click-to-drill
├── Charts / MapView     Toggle between analytics charts and geographic map
│   ├── Charts           Timeline + pie + bar charts (Recharts)
│   └── MapView          NYC map with stations, cameras, patrols
├── AlertsPanel          Real-time anomaly alerts (both roles)
├── IcoWatchlistPanel    Watchlist management (ICO only)
└── AuditTrailPanel      Dashboard audit trail (ICO only)
```

### State Management
All state lives in `App.js` via React `useState` hooks. No external state library. Props are passed down to child components. Callbacks flow up for user interactions.

### ES Direct Queries
The frontend queries Elasticsearch directly from the browser via CORS (no backend API layer). All queries are constructed in `App.js` and sent via `fetch()` to `REACT_APP_ES_URL` (default `http://localhost:9200`).

| Query | Index | Purpose |
|-------|-------|---------|
| Search | `unified-audit-logs/_search` | Full-text + filtered event search |
| Alerts | `audit-alerts/_search` | Recent alerts, filtered by type/time |
| Charts | `unified-audit-logs/_search` | Date histogram (15-min buckets), terms aggs |
| Alert overlay | `audit-alerts/_search` | Alert date histogram for timeline dots |
| Watchlists | `ico-watchlists/_search` | Load watchlist items by type |
| Watchlist CRUD | `ico-watchlists/_doc/*` | Add/delete watchlist items |
| Audit trail | `audit-dashboard-queries/_search` | Load dashboard audit entries |
| Audit logging | `audit-dashboard-queries/_doc` | Log searches and record views |
| Audit trail (ICO) | `ico-audit-trail/_search` | ICO action history |

### Alert Color Coding
| Type | Color | Icon |
|------|-------|------|
| VIP_lookup | Red (#e74c3c) | !! |
| High_volume | Orange (#e67e22) | >> |
| Off_hours | Gold (#f39c12) | ** |
| Sensitive_location | Purple (#9b59b6) | @@ |
| ICO_tagged | Teal (#14b8a6) | IC |
| Watched_camera | Pink (#ec4899) | [] |

### Live Polling
When live mode is enabled (default):
- Alerts refresh every 10 seconds
- Charts refresh every 15 seconds
- Search results do not auto-refresh

---

## 9. Environment Variables

### docker-compose.yml — All Variables

**Zookeeper:**
| Variable | Value |
|----------|-------|
| `ZOOKEEPER_CLIENT_PORT` | `2181` |
| `ZOOKEEPER_TICK_TIME` | `2000` |

**Kafka:**
| Variable | Value |
|----------|-------|
| `KAFKA_BROKER_ID` | `1` |
| `KAFKA_ZOOKEEPER_CONNECT` | `zookeeper:2181` |
| `KAFKA_LISTENERS` | `PLAINTEXT://0.0.0.0:9092` |
| `KAFKA_ADVERTISED_LISTENERS` | `PLAINTEXT://kafka:9092` |
| `KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR` | `1` |
| `KAFKA_AUTO_CREATE_TOPICS_ENABLE` | `true` |

**Elasticsearch:**
| Variable | Value |
|----------|-------|
| `discovery.type` | `single-node` |
| `xpack.security.enabled` | `false` |
| `http.cors.enabled` | `true` |
| `http.cors.allow-origin` | `'"*"'` |
| `http.cors.allow-headers` | `X-Requested-With,X-Auth-Token,Content-Type,Content-Length,Authorization` |
| `http.cors.allow-methods` | `OPTIONS,HEAD,GET,POST,PUT,DELETE` |
| `ES_JAVA_OPTS` | `-Xms512m -Xmx512m` |

**Kibana:**
| Variable | Value |
|----------|-------|
| `ELASTICSEARCH_HOSTS` | `http://elasticsearch:9200` |

**Producer:**
| Variable | Value |
|----------|-------|
| `KAFKA_BROKER` | `kafka:9092` |

**Consumer:**
| Variable | Value |
|----------|-------|
| `KAFKA_BROKER` | `kafka:9092` |
| `ES_HOST` | `http://elasticsearch:9200` |

**Anomaly:**
| Variable | Value |
|----------|-------|
| `KAFKA_BROKER` | `kafka:9092` |
| `ES_HOST` | `http://elasticsearch:9200` |
| `VIP_LIST` | `Trump;Biden;Adams;Hochul` |

**Frontend:**
| Variable | Value |
|----------|-------|
| `REACT_APP_ES_URL` | `http://localhost:9200` (build-time default) |

---

## 10. Operational Procedures

### Start the Platform
```bash
docker compose up --build -d
```
Services start in dependency order. Startup delays are hardcoded:
- Consumer waits 20s for ES/Kafka
- Producer waits 25s for Consumer to create the index
- Anomaly waits 25s for ES/Kafka

### Check Service Health
```bash
# All containers running
docker compose ps

# Producer generating events
docker compose logs -f audit-producer

# Consumer indexing
docker compose logs -f audit-consumer

# Anomaly detecting
docker compose logs -f audit-anomaly

# ES responding
curl -s "http://localhost:9200/_cat/health?v"

# Event count
curl -s "http://localhost:9200/unified-audit-logs/_count" | python3 -m json.tool

# Alert count
curl -s "http://localhost:9200/audit-alerts/_count" | python3 -m json.tool
```

### Stop the Platform
```bash
docker compose down
```
Data persists in Docker volumes. To remove volumes too:
```bash
docker compose down -v
```

### Rebuild a Single Service
```bash
docker compose up --build -d audit-producer
```

### Rebuild Everything
```bash
docker compose down && docker compose up --build -d
```

### Reset All ES Indices
```bash
# Delete all indices (quote URLs for zsh)
curl -X DELETE "http://localhost:9200/unified-audit-logs"
curl -X DELETE "http://localhost:9200/audit-alerts"
curl -X DELETE "http://localhost:9200/ico-watchlists"
curl -X DELETE "http://localhost:9200/ico-audit-trail"
curl -X DELETE "http://localhost:9200/audit-dashboard-queries"

# Restart services to recreate indices and reseed watchlists
docker compose restart audit-consumer audit-anomaly
```

### View Logs for Debugging
```bash
# Tail all services
docker compose logs -f --tail=50

# Specific service
docker compose logs -f --tail=100 audit-anomaly
```

### Access Kibana Dev Tools
1. Open http://localhost:5601
2. Navigate to Management → Dev Tools
3. Example queries:
```
GET unified-audit-logs/_search?size=5
GET audit-alerts/_search?size=5
GET ico-watchlists/_search
GET audit-dashboard-queries/_search?size=5
```

### Frontend Development
The frontend is served by Nginx from a production build. To iterate locally without Docker:
```bash
cd frontend
npm install
REACT_APP_ES_URL=http://localhost:9200 npm start
```
Requires ES to be running and CORS-enabled.

---

## 11. Known Gotchas

### ES CORS Nested Quotes
The `http.cors.allow-origin` value in `docker-compose.yml` must use nested quotes:
```yaml
http.cors.allow-origin: '"*"'
```
The outer quotes are for YAML, the inner quotes are what ES actually sees. Without the inner quotes, ES rejects CORS requests with an opaque error.

### zsh Curl Quoting
zsh treats `?` as a glob character. Always quote URLs containing query parameters:
```bash
# Wrong — zsh will try to glob
curl http://localhost:9200/unified-audit-logs/_count?pretty

# Right
curl "http://localhost:9200/unified-audit-logs/_count?pretty"
```

### ES Environment Variable Format
Use key-value map format for ES environment variables in docker-compose.yml, not the list format:
```yaml
# Correct (map format)
environment:
  discovery.type: single-node

# Incorrect (list format may cause issues)
environment:
  - discovery.type=single-node
```

### Race Conditions on Startup
Services have hardcoded delays (20–25s) to wait for dependencies. On slow machines or cold Docker cache, these may not be enough. If a service exits early, restart it:
```bash
docker compose restart audit-consumer
```

### JsonElement Serialization
The Consumer must manually convert `System.Text.Json.JsonElement` values from the `Details` dictionary to native types (string, long, double, bool) before indexing to ES. NEST uses Newtonsoft.Json internally and cannot serialize `JsonElement` directly — it would index empty objects or throw.

### React ESLint Exhaustive Deps
When adding `useEffect` hooks, list all dependencies explicitly. Do not use `eslint-disable-line react-hooks/exhaustive-deps` — react-scripts enforces this rule as an error.

### Docker Build Context
All .NET services use the project root as their Docker build context so that the `Shared/` project reference resolves correctly. The Dockerfile paths are relative to root:
```yaml
build:
  context: .
  dockerfile: Producer/Dockerfile
```

### Off-Hours Detection vs Generation
The Producer generates off-hours events with timestamps in 2am–5am UTC (5% chance). The Anomaly detector flags events with hours < 6 or > 22 UTC. These ranges overlap but are not identical — the detection window is wider than the generation window.
