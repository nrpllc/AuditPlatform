using Confluent.Kafka;
using System.Text.Json;
using Shared;

var kafkaBroker = Environment.GetEnvironmentVariable("KAFKA_BROKER") ?? "kafka:9092";
var topic = "unified-audit";

Console.WriteLine($"Producer starting... Kafka broker: {kafkaBroker}");

// Wait for Kafka and Consumer to be ready (Consumer creates ES index at ~20s)
await Task.Delay(25000);

var producerConfig = new ProducerConfig
{
    BootstrapServers = kafkaBroker,
    MessageTimeoutMs = 10000
};

var rand = new Random();

string[] systems = { "DAS1", "DAS2", "GenetecVMS", "Siren" };
string[] users = { "Officer123", "Officer456", "Officer789", "DetSmith", "DetJones",
                   "SgtWilson", "LtGarcia", "AdminUser01", "AnalystKim", "AnalystPatel" };
string[] roles = { "Patrol", "Detective", "Sergeant", "Lieutenant", "Admin", "Analyst" };

string[] das1Actions = { "search_query", "view_record", "export_data", "login", "logout" };
string[] das2Actions = { "search_query", "view_record", "update_record", "delete_record", "login" };
string[] genetecActions = { "view_camera", "playback_video", "export_clip", "ptz_control", "login" };
string[] sirenActions = { "search_alert", "create_alert", "dismiss_alert", "view_report", "login" };

string[] das1Resources = { "person_record", "vehicle_record", "incident_report" };
string[] das2Resources = { "person_record", "case_file", "warrant_record" };
string[] genetecResources = { "camera_feed", "recorded_video", "alarm_event" };
string[] sirenResources = { "alert_notification", "dispatch_record", "patrol_log" };

// VIP names that will trigger anomaly alerts (mixed in occasionally)
string[] vipNames = { "Donald Trump", "Joe Biden", "Mayor Adams", "Governor Hochul" };
string[] normalQueryTerms = { "John Doe", "Jane Smith", "Robert Johnson", "Maria Garcia",
                               "Michael Brown", "Lisa Wong", "David Lee", "Sarah Miller",
                               "DOB 01/01/1980", "plate ABC1234", "case 2024-5678" };

string[] cameraIds = { "Camera#101", "Camera#202", "Camera#303", "Camera#404",
                       "Camera#505", "Camera#606", "Camera#707", "Camera#808", "Camera#872" };
string[] cameraLocations = { "Times Square", "Central Park", "Brooklyn Bridge", "Grand Central",
                             "Penn Station", "City Hall", "Wall Street", "Harlem 125th St" };
string[] workstationLocations = { "1PP", "Midtown South", "Midtown North", "Central Park Pct",
                                  "Lower Manhattan", "Brooklyn North" };

var patrolZones = new (string Name, double Lat, double Lng)[]
{
    ("East Village Patrol",        40.7265, -73.9815),
    ("Washington Heights Patrol",  40.8398, -73.9395),
    ("Bushwick Patrol",            40.6944, -73.9213),
    ("South Bronx Patrol",         40.8176, -73.9209),
    ("Jackson Heights Patrol",     40.7497, -73.8831),
    ("Bed-Stuy Patrol",            40.6872, -73.9418),
    ("Upper West Side Patrol",     40.7870, -73.9754),
    ("Chinatown Patrol",           40.7158, -73.9970),
    ("Astoria Patrol",             40.7723, -73.9303),
    ("Flatbush Patrol",            40.6527, -73.9597),
};

using var producer = new ProducerBuilder<Null, string>(producerConfig).Build();

Console.WriteLine("Producer connected. Generating audit events...");

int eventCount = 0;
while (true)
{
    try
    {
        var evt = GenerateRandomAuditEvent(rand);
        var json = JsonSerializer.Serialize(evt);

        await producer.ProduceAsync(topic, new Message<Null, string> { Value = json });
        eventCount++;
        Console.WriteLine($"[{eventCount}] Produced: {evt.System}/{evt.Action} by {evt.UserId} " +
                          $"({evt.ResourceType}) {(evt.QueryTerms != null ? $"query=\"{evt.QueryTerms}\"" : "")}");

        // Vary the delay: mostly ~500ms, occasionally burst
        int delay = rand.Next(100) < 5 ? rand.Next(20, 80) : rand.Next(300, 800);
        await Task.Delay(delay);
    }
    catch (ProduceException<Null, string> ex)
    {
        Console.Error.WriteLine($"Produce error: {ex.Error.Reason}");
        await Task.Delay(2000);
    }
    catch (Exception ex)
    {
        Console.Error.WriteLine($"Error: {ex.Message}");
        await Task.Delay(2000);
    }
}

AuditEvent GenerateRandomAuditEvent(Random rng)
{
    var system = systems[rng.Next(systems.Length)];
    var userId = users[rng.Next(users.Length)];
    var userRole = roles[rng.Next(roles.Length)];

    string action, resourceType, resourceId;
    string? queryTerms = null;
    var details = new Dictionary<string, object>();
    bool isMobile = rng.Next(100) < 50;

    if (isMobile)
    {
        var zone = patrolZones[rng.Next(patrolZones.Length)];
        double jitterLat = (rng.NextDouble() - 0.5) * 0.006;
        double jitterLng = (rng.NextDouble() - 0.5) * 0.006;
        details["access_type"] = "mobile";
        details["patrol_zone"] = zone.Name;
        details["mobile_lat"] = Math.Round(zone.Lat + jitterLat, 6);
        details["mobile_lng"] = Math.Round(zone.Lng + jitterLng, 6);
    }
    else
    {
        var workstation = workstationLocations[rng.Next(workstationLocations.Length)];
        details["access_type"] = "desktop";
        details["workstation_location"] = workstation;
    }

    switch (system)
    {
        case "DAS1":
            action = das1Actions[rng.Next(das1Actions.Length)];
            resourceType = das1Resources[rng.Next(das1Resources.Length)];
            resourceId = $"NYCID-{rng.Next(100000, 999999)}";
            if (action == "search_query")
            {
                // 10% chance of VIP name
                queryTerms = rng.Next(100) < 10
                    ? vipNames[rng.Next(vipNames.Length)]
                    : normalQueryTerms[rng.Next(normalQueryTerms.Length)];
            }
            break;

        case "DAS2":
            action = das2Actions[rng.Next(das2Actions.Length)];
            resourceType = das2Resources[rng.Next(das2Resources.Length)];
            resourceId = $"DAS2-{rng.Next(100000, 999999)}";
            if (action == "search_query")
            {
                queryTerms = rng.Next(100) < 10
                    ? vipNames[rng.Next(vipNames.Length)]
                    : normalQueryTerms[rng.Next(normalQueryTerms.Length)];
            }
            break;

        case "GenetecVMS":
            action = genetecActions[rng.Next(genetecActions.Length)];
            resourceType = genetecResources[rng.Next(genetecResources.Length)];
            var camId = cameraIds[rng.Next(cameraIds.Length)];
            resourceId = camId;
            var loc = cameraLocations[rng.Next(cameraLocations.Length)];
            details["camera_location"] = loc;
            details["duration_seconds"] = rng.Next(5, 3600);
            break;

        case "Siren":
            action = sirenActions[rng.Next(sirenActions.Length)];
            resourceType = sirenResources[rng.Next(sirenResources.Length)];
            resourceId = $"SIREN-{rng.Next(10000, 99999)}";
            if (action == "search_alert")
            {
                queryTerms = normalQueryTerms[rng.Next(normalQueryTerms.Length)];
            }
            break;

        default:
            action = "unknown";
            resourceType = "unknown";
            resourceId = "unknown";
            break;
    }

    // Occasionally generate off-hours timestamps (3am-5am)
    var timestamp = DateTime.UtcNow;
    if (rng.Next(100) < 5)
    {
        timestamp = timestamp.Date.AddHours(rng.Next(2, 5)).AddMinutes(rng.Next(60));
    }

    return new AuditEvent
    {
        Timestamp = timestamp,
        UserId = userId,
        UserRole = userRole,
        System = system,
        Action = action,
        ResourceType = resourceType,
        ResourceId = resourceId,
        QueryTerms = queryTerms,
        Details = details
    };
}
