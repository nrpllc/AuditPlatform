FROM mcr.microsoft.com/dotnet/sdk:7.0 AS build
WORKDIR /src
COPY Shared/Shared.csproj Shared/
COPY Anomaly/Anomaly.csproj Anomaly/
RUN dotnet restore Anomaly/Anomaly.csproj
COPY Shared/ Shared/
COPY Anomaly/ Anomaly/
RUN dotnet publish Anomaly/Anomaly.csproj -c Release -o /app

FROM mcr.microsoft.com/dotnet/runtime:7.0
WORKDIR /app
COPY --from=build /app ./
ENTRYPOINT ["dotnet", "Anomaly.dll"]
