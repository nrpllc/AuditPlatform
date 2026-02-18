using Confluent.Kafka;
using Nest;
using System.Text.Json;
using Shared;

var kafkaBroker = Environment.GetEnvironmentVariable("KAFKA_BROKER") ?? "kafka:9092";
var esHost = Environment.GetEnvironmentVariable("ES_HOST") ?? "http://elasticsearch:9200";
var topic = "unified-audit";

Console.WriteLine($"Consumer starting... Kafka: {kafkaBroker}, ES: {esHost}");

// Wait for dependencies to be ready
await Task.Delay(20000);

// Elasticsearch client setup
var settings = new ConnectionSettings(new Uri(esHost))
    .DefaultIndex("unified-audit-logs")
    .DefaultMappingFor<AuditEvent>(m => m.IdProperty(p => p.ResourceId));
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

// Create index if it doesn't exist
var indexExists = elasticClient.Indices.Exists("unified-audit-logs");
if (!indexExists.Exists)
{
    var createIndex = elasticClient.Indices.Create("unified-audit-logs", c => c
        .Map<AuditEvent>(m => m
            .AutoMap()
            .Properties(p => p
                .Date(d => d.Name(n => n.Timestamp))
                .Keyword(k => k.Name(n => n.UserId))
                .Keyword(k => k.Name(n => n.UserRole))
                .Keyword(k => k.Name(n => n.System))
                .Keyword(k => k.Name(n => n.Action))
                .Keyword(k => k.Name(n => n.ResourceType))
                .Keyword(k => k.Name(n => n.ResourceId))
                .Text(t => t.Name(n => n.QueryTerms))
                .Object<Dictionary<string, object>>(o => o
                    .Name(n => n.Details)
                    .Properties(dp => dp
                        .Keyword(k => k.Name("camera_location"))
                        .Keyword(k => k.Name("workstation_location"))
                        .Number(n => n.Name("duration_seconds").Type(NumberType.Integer))
                        .Keyword(k => k.Name("access_type"))
                        .Keyword(k => k.Name("patrol_zone"))
                        .Number(n => n.Name("mobile_lat").Type(NumberType.Double))
                        .Number(n => n.Name("mobile_lng").Type(NumberType.Double))
                    )
                )
            )
        )
    );
    Console.WriteLine($"Index creation: {(createIndex.IsValid ? "OK" : createIndex.DebugInformation)}");
}

// Kafka consumer setup
var consumerConfig = new ConsumerConfig
{
    BootstrapServers = kafkaBroker,
    GroupId = "audit-indexer-group",
    AutoOffsetReset = AutoOffsetReset.Earliest,
    EnableAutoCommit = true
};

using var consumer = new ConsumerBuilder<Ignore, string>(consumerConfig).Build();
consumer.Subscribe(topic);

Console.WriteLine("Consumer subscribed. Waiting for messages...");

var cts = new CancellationTokenSource();
Console.CancelKeyPress += (_, e) => { e.Cancel = true; cts.Cancel(); };

int indexed = 0;
try
{
    while (!cts.Token.IsCancellationRequested)
    {
        try
        {
            var result = consumer.Consume(cts.Token);
            if (result?.Message == null) continue;

            var json = result.Message.Value;
            var evt = JsonSerializer.Deserialize<AuditEvent>(json);
            if (evt == null) continue;

            // Convert JsonElement values to primitives so NEST/Newtonsoft can serialize them
            if (evt.Details != null)
            {
                var converted = new Dictionary<string, object>();
                foreach (var kvp in evt.Details)
                {
                    if (kvp.Value is System.Text.Json.JsonElement elem)
                    {
                        converted[kvp.Key] = elem.ValueKind switch
                        {
                            System.Text.Json.JsonValueKind.String => elem.GetString()!,
                            System.Text.Json.JsonValueKind.Number => elem.TryGetInt64(out var l) ? (object)l : elem.GetDouble(),
                            System.Text.Json.JsonValueKind.True => true,
                            System.Text.Json.JsonValueKind.False => false,
                            _ => elem.ToString()
                        };
                    }
                    else
                    {
                        converted[kvp.Key] = kvp.Value;
                    }
                }
                evt.Details = converted;
            }

            var response = elasticClient.Index(evt, i => i.Index("unified-audit-logs"));
            indexed++;

            if (!response.IsValid)
            {
                Console.Error.WriteLine($"Indexing error: {response.DebugInformation}");
            }
            else if (indexed % 10 == 0)
            {
                Console.WriteLine($"[{indexed}] Indexed: {evt.System}/{evt.Action} by {evt.UserId}");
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
    Console.WriteLine("Consumer shutting down...");
}
finally
{
    consumer.Close();
}
