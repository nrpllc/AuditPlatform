namespace Shared;

public class Alert
{
    public DateTime Timestamp { get; set; }
    public string AlertType { get; set; } = string.Empty;
    public string UserId { get; set; } = string.Empty;
    public string System { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public string? CameraLocation { get; set; }
    public string? WorkstationLocation { get; set; }
}
