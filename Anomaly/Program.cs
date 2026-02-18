using Confluent.Kafka;
using Nest;
using System.Text.Json;
using Shared;

var kafkaBroker = Environment.GetEnvironmentVariable("KAFKA_BROKER") ?? "kafka:9092";
var esHost = Environment.GetEnvironmentVariable("ES_HOST") ?? "http://elasticsearch:9200";
var vipListEnv = Environment.GetEnvironmentVariable("VIP_LIST") ?? "Trump;Biden;Adams;Hochul";
var topic = "unified-audit";

var seedVips = vipListEnv.Split(';', StringSplitOptions.RemoveEmptyEntries).ToList();
var seedLocations = new List<string> { "city hall", "wall street" };

Console.WriteLine($"Anomaly service starting... Kafka: {kafkaBroker}, ES: {esHost}");

// Wait for dependencies
await Task.Delay(25000);

// Elasticsearch client
var settings = new ConnectionSettings(new Uri(esHost))
    .DefaultIndex("audit-alerts");
var elasticClient = new ElasticClient(settings);

// Verify ES connection
int retries = 0;
while (retries < 30)
{
    try
    {
        var ping = elasticClient.Ping();
        if (ping.IsValid)
        {
            Console.WriteLine("Connected to Elasticsearch.");
            break;
        }
    }
    catch { }
    retries++;
    Console.WriteLine($"Waiting for Elasticsearch... (attempt {retries})");
    await Task.Delay(5000);
}

// Create alerts index
var indexExists = elasticClient.Indices.Exists("audit-alerts");
if (!indexExists.Exists)
{
    var createIndex = elasticClient.Indices.Create("audit-alerts", c => c
        .Map<Alert>(m => m
            .AutoMap()
            .Properties(p => p
                .Date(d => d.Name(n => n.Timestamp))
                .Keyword(k => k.Name(n => n.AlertType))
                .Keyword(k => k.Name(n => n.UserId))
                .Keyword(k => k.Name(n => n.System))
                .Text(t => t.Name(n => n.Description))
                .Keyword(k => k.Name(n => n.CameraLocation))
                .Keyword(k => k.Name(n => n.WorkstationLocation))
            )
        )
    );
    Console.WriteLine($"Alerts index creation: {(createIndex.IsValid ? "OK" : createIndex.DebugInformation)}");
}

// Create ico-watchlists index and seed defaults
var wlIndexExists = elasticClient.Indices.Exists("ico-watchlists");
if (!wlIndexExists.Exists)
{
    var createWlIndex = elasticClient.Indices.Create("ico-watchlists", c => c
        .Map<WatchlistItem>(m => m
            .Properties(p => p
                .Keyword(k => k.Name("type"))
                .Keyword(k => k.Name("value"))
                .Keyword(k => k.Name("addedBy"))
                .Date(d => d.Name("addedAt"))
            )
        )
    );
    Console.WriteLine($"Watchlists index creation: {(createWlIndex.IsValid ? "OK" : createWlIndex.DebugInformation)}");

    // Seed default VIP names
    foreach (var vip in seedVips)
    {
        elasticClient.Index(new WatchlistItem
        {
            Type = "vip_name",
            Value = vip,
            AddedBy = "system",
            AddedAt = DateTime.UtcNow
        }, i => i.Index("ico-watchlists"));
    }

    // Seed default sensitive locations
    foreach (var loc in seedLocations)
    {
        elasticClient.Index(new WatchlistItem
        {
            Type = "sensitive_location",
            Value = loc,
            AddedBy = "system",
            AddedAt = DateTime.UtcNow
        }, i => i.Index("ico-watchlists"));
    }
    Console.WriteLine("Seeded default watchlist entries.");
}

// Create ico-audit-trail index
var auditTrailExists = elasticClient.Indices.Exists("ico-audit-trail");
if (!auditTrailExists.Exists)
{
    elasticClient.Indices.Create("ico-audit-trail", c => c
        .Map(m => m
            .Properties(p => p
                .Date(d => d.Name("timestamp"))
                .Keyword(k => k.Name("action"))
                .Keyword(k => k.Name("watchlistType"))
                .Keyword(k => k.Name("value"))
                .Keyword(k => k.Name("performedBy"))
                .Keyword(k => k.Name("alertType"))
            )
        )
    );
    Console.WriteLine("ICO audit trail index created.");
}

// Create audit-dashboard-queries index (audit-of-audit: tracks who searches/views audit records)
var dashQueryExists = elasticClient.Indices.Exists("audit-dashboard-queries");
if (!dashQueryExists.Exists)
{
    elasticClient.Indices.Create("audit-dashboard-queries", c => c
        .Map(m => m
            .Properties(p => p
                .Date(d => d.Name("timestamp"))
                .Keyword(k => k.Name("role"))
                .Keyword(k => k.Name("actionType"))
                .Text(t => t.Name("queryTerms"))
                .Object<object>(o => o
                    .Name("filters")
                    .Properties(fp => fp
                        .Keyword(k => k.Name("system"))
                        .Keyword(k => k.Name("action"))
                    )
                )
                .Number(n => n.Name("resultCount").Type(NumberType.Integer))
                .Object<object>(o => o
                    .Name("viewedRecord")
                    .Properties(vp => vp
                        .Keyword(k => k.Name("userId"))
                        .Keyword(k => k.Name("system"))
                        .Keyword(k => k.Name("action"))
                        .Keyword(k => k.Name("resourceType"))
                        .Keyword(k => k.Name("resourceId"))
                        .Date(d => d.Name("recordTimestamp"))
                    )
                )
            )
        )
    );
    Console.WriteLine("Dashboard queries audit index created.");
}

// Dynamic watchlists
var vipNames = new List<string>(seedVips);
var sensitiveLocations = new List<string>(seedLocations);
var watchedCameras = new List<string>();

DateTime lastWatchlistRefresh = DateTime.MinValue;
TimeSpan refreshInterval = TimeSpan.FromSeconds(30);

void RefreshWatchlists()
{
    if ((DateTime.UtcNow - lastWatchlistRefresh) < refreshInterval)
        return;

    try
    {
        var searchResponse = elasticClient.Search<WatchlistItem>(s => s
            .Index("ico-watchlists")
            .Size(1000)
            .Query(q => q.MatchAll())
        );

        if (searchResponse.IsValid)
        {
            var items = searchResponse.Documents.ToList();
            vipNames = items.Where(i => i.Type == "vip_name")
                            .Select(i => i.Value).ToList();
            sensitiveLocations = items.Where(i => i.Type == "sensitive_location")
                                      .Select(i => i.Value).ToList();
            watchedCameras = items.Where(i => i.Type == "camera")
                                  .Select(i => i.Value).ToList();

            Console.WriteLine($"Watchlists refreshed: {vipNames.Count} VIPs, " +
                              $"{sensitiveLocations.Count} locations, {watchedCameras.Count} cameras");
        }
    }
    catch (Exception ex)
    {
        Console.Error.WriteLine($"Watchlist refresh error: {ex.Message}");
    }

    lastWatchlistRefresh = DateTime.UtcNow;
}

// Kafka consumer (separate group from indexer)
var consumerConfig = new ConsumerConfig
{
    BootstrapServers = kafkaBroker,
    GroupId = "audit-anomaly-group",
    AutoOffsetReset = AutoOffsetReset.Earliest,
    EnableAutoCommit = true
};

using var consumer = new ConsumerBuilder<Ignore, string>(consumerConfig).Build();
consumer.Subscribe(topic);

Console.WriteLine("Anomaly service subscribed. Monitoring for anomalies...");

// Volume tracking
var eventCounts = new Dictionary<string, int>();
DateTime windowStart = DateTime.UtcNow;
int volumeThreshold = 50;

var cts = new CancellationTokenSource();
Console.CancelKeyPress += (_, e) => { e.Cancel = true; cts.Cancel(); };

int alertCount = 0;

try
{
    while (!cts.Token.IsCancellationRequested)
    {
        RefreshWatchlists();

        try
        {
            var result = consumer.Consume(cts.Token);
            if (result?.Message == null) continue;

            var json = result.Message.Value;
            var evt = JsonSerializer.Deserialize<AuditEvent>(json);
            if (evt == null) continue;

            // Extract locations for alert context
            string? evtWorkstation = null;
            string? evtCamera = null;
            string? evtPatrolZone = null;
            string? evtAccessType = null;
            if (evt.Details != null)
            {
                if (evt.Details.TryGetValue("workstation_location", out var wsObj))
                    evtWorkstation = wsObj?.ToString();
                if (evt.Details.TryGetValue("camera_location", out var camObj))
                    evtCamera = camObj?.ToString();
                if (evt.Details.TryGetValue("patrol_zone", out var pzObj))
                    evtPatrolZone = pzObj?.ToString();
                if (evt.Details.TryGetValue("access_type", out var atObj))
                    evtAccessType = atObj?.ToString();
            }

            // === VIP Keyword Detection ===
            var content = $"{evt.QueryTerms} {evt.ResourceId}".ToLower();
            foreach (var vip in vipNames)
            {
                if (content.Contains(vip.ToLower()))
                {
                    IndexAlert("VIP_lookup", evt.UserId, evt.System,
                        $"{evt.UserId} accessed VIP data: \"{evt.QueryTerms}\" on {evt.System} " +
                        $"(Resource: {evt.ResourceId}, Action: {evt.Action})",
                        evtCamera, evtWorkstation);
                    break;
                }
            }

            // === Volume Burst Detection ===
            if ((DateTime.UtcNow - windowStart) > TimeSpan.FromMinutes(1))
            {
                eventCounts.Clear();
                windowStart = DateTime.UtcNow;
            }

            if (!eventCounts.ContainsKey(evt.UserId))
                eventCounts[evt.UserId] = 0;
            eventCounts[evt.UserId]++;

            if (eventCounts[evt.UserId] == volumeThreshold)
            {
                IndexAlert("High_volume", evt.UserId, evt.System,
                    $"{evt.UserId} performed {eventCounts[evt.UserId]} actions in 1 minute " +
                    $"(threshold: {volumeThreshold})",
                    evtCamera, evtWorkstation);
            }

            // === Off-Hours Access Detection ===
            var hour = evt.Timestamp.Hour;
            if (hour < 6 || hour > 22)
            {
                var locationCtx = evtAccessType == "mobile"
                    ? $"Mobile: {evtPatrolZone}" : $"Workstation: {evtWorkstation}";
                IndexAlert("Off_hours", evt.UserId, evt.System,
                    $"{evt.UserId} ({evt.UserRole}) accessed {evt.System} at {evt.Timestamp:HH:mm} UTC " +
                    $"(Action: {evt.Action}, Resource: {evt.ResourceType}, {locationCtx})",
                    evtCamera, evtWorkstation);
            }

            // === Sensitive Camera Location Detection ===
            if (evt.System == "GenetecVMS" && evt.Details != null)
            {
                if (evt.Details.TryGetValue("camera_location", out var locObj))
                {
                    var location = locObj?.ToString()?.ToLower() ?? "";

                    foreach (var loc in sensitiveLocations)
                    {
                        if (location.Contains(loc.ToLower()))
                        {
                            IndexAlert("Sensitive_location", evt.UserId, evt.System,
                                $"{evt.UserId} viewed camera at sensitive location: {locObj} " +
                                $"(Camera: {evt.ResourceId})",
                                evtCamera, evtWorkstation);
                            break;
                        }
                    }
                }

                // === Watched Camera Detection ===
                if (watchedCameras.Count > 0)
                {
                    var cameraId = evt.ResourceId?.ToLower() ?? "";
                    foreach (var cam in watchedCameras)
                    {
                        if (cameraId.Contains(cam.ToLower()))
                        {
                            IndexAlert("Watched_camera", evt.UserId, evt.System,
                                $"{evt.UserId} accessed watched camera: {evt.ResourceId} " +
                                $"(Location: {evt.Details?.GetValueOrDefault("camera_location")})",
                                evtCamera, evtWorkstation);
                            break;
                        }
                    }
                }
            }
        }
        catch (ConsumeException ex)
        {
            Console.Error.WriteLine($"Consume error: {ex.Error.Reason}");
        }
    }
}
catch (OperationCanceledException)
{
    Console.WriteLine("Anomaly service shutting down...");
}
finally
{
    consumer.Close();
}

void IndexAlert(string alertType, string userId, string system, string description,
    string? cameraLocation = null, string? workstationLocation = null)
{
    var alert = new Alert
    {
        Timestamp = DateTime.UtcNow,
        AlertType = alertType,
        UserId = userId,
        System = system,
        Description = description,
        CameraLocation = cameraLocation,
        WorkstationLocation = workstationLocation
    };

    var response = elasticClient.Index(alert, i => i.Index("audit-alerts"));
    alertCount++;

    if (response.IsValid)
    {
        Console.WriteLine($"[ALERT #{alertCount}] {alertType}: {description}");
    }
    else
    {
        Console.Error.WriteLine($"Alert indexing error: {response.DebugInformation}");
    }
}
