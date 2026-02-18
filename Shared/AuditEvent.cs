namespace Shared;

public class AuditEvent
{
    public DateTime Timestamp { get; set; }
    public string UserId { get; set; } = string.Empty;
    public string UserRole { get; set; } = string.Empty;
    public string System { get; set; } = string.Empty;
    public string Action { get; set; } = string.Empty;
    public string ResourceType { get; set; } = string.Empty;
    public string ResourceId { get; set; } = string.Empty;
    public string? QueryTerms { get; set; }
    public Dictionary<string, object>? Details { get; set; }
}
