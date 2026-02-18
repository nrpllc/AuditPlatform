# AuditPlatform

A proof-of-concept unified auditing platform that monitors user activity across multiple law enforcement data systems. Ingests audit events in real-time via Kafka, detects anomalous behavior, and surfaces findings through an interactive React dashboard.

## Architecture

```
Producer (C#) ──▶ Kafka ──▶ Consumer (C#) ──▶ Elasticsearch ──▶ React Dashboard
                    │
                    └──▶ Anomaly Detector (C#) ──▶ Elasticsearch (alerts)
```

**8 services, fully Dockerized:**

| Service | Tech | Purpose |
|---------|------|---------|
| Zookeeper | Confluent 7.4.0 | Kafka coordination |
| Kafka | Confluent 7.4.0 | Event streaming |
| Elasticsearch | 8.9.0 | Event storage & search |
| Kibana | 8.9.0 | ES dev tools |
| audit-producer | C# .NET 7 | Generates synthetic audit events |
| audit-consumer | C# .NET 7 | Indexes events to ES |
| audit-anomaly | C# .NET 7 | Real-time anomaly detection |
| frontend | React 18 / Nginx | Interactive dashboard |

## Quick Start

### Prerequisites
- Docker & Docker Compose

### Deploy

```bash
git clone https://github.com/<your-username>/AuditPlatform.git
cd AuditPlatform
docker compose up --build -d
```

Services start in dependency order with built-in startup delays (20-25s) for Kafka/ES readiness.

### Access

| Service | URL |
|---------|-----|
| Dashboard | http://localhost:3000 |
| Elasticsearch | http://localhost:9200 |
| Kibana | http://localhost:5601 |

### Verify

```bash
# All containers running
docker compose ps

# Event count growing
curl -s "http://localhost:9200/unified-audit-logs/_count"

# Alerts being generated
curl -s "http://localhost:9200/audit-alerts/_count"
```

### Stop

```bash
docker compose down        # keep data
docker compose down -v     # remove data volumes too
```

## Elasticsearch Indices

| Index | Created By | Purpose |
|-------|-----------|---------|
| `unified-audit-logs` | Consumer | All audit events from all systems |
| `audit-alerts` | Anomaly | Anomaly detection alerts |
| `ico-watchlists` | Anomaly | ICO-managed watchlists (VIP names, locations, cameras) |
| `ico-audit-trail` | Anomaly | Audit trail of watchlist management actions |
| `audit-dashboard-queries` | Anomaly | Audit-of-audit: logs every dashboard search and record view |

## Anomaly Detection Rules

| Rule | Trigger |
|------|---------|
| **VIP_lookup** | Query or resource matches a VIP name |
| **High_volume** | User exceeds 50 events in 1-minute window |
| **Off_hours** | Event timestamp outside 6am-10pm UTC |
| **Sensitive_location** | Camera at a watchlisted location |
| **Watched_camera** | Specific camera ID on the watchlist |

## Data Systems Monitored

- **DAS1** / **DAS2** — Data access systems
- **GenetecVMS** — Video management system
- **Siren** — Intelligence platform

## Dashboard Roles

| Role | Systems | Features |
|------|---------|----------|
| Admin | All 4 systems | Search, alerts, analytics, map |
| ICO | DAS2 + Siren | Search, alerts, watchlists, audit trail |

## Project Structure

```
AuditPlatform/
├── docker-compose.yml      # Full stack orchestration
├── Shared/                 # Shared C# models (AuditEvent, Alert, WatchlistItem)
├── Producer/               # Kafka event producer + Dockerfile
├── Consumer/               # Kafka consumer + ES indexer + Dockerfile
├── Anomaly/                # Anomaly detection service + Dockerfile
├── frontend/               # React 18 dashboard + Dockerfile + nginx.conf
└── RUNBOOK.md              # Detailed operational documentation
```

## Rebuilding

```bash
# Rebuild everything
docker compose down && docker compose up --build -d

# Rebuild a single service
docker compose up --build -d audit-producer

# Reset ES data
curl -X DELETE "http://localhost:9200/unified-audit-logs"
curl -X DELETE "http://localhost:9200/audit-alerts"
docker compose restart audit-consumer audit-anomaly
```

## Documentation

See [RUNBOOK.md](RUNBOOK.md) for detailed component documentation, data models, environment variables, and operational procedures.
