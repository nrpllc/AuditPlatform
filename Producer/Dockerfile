FROM mcr.microsoft.com/dotnet/sdk:7.0 AS build
WORKDIR /src
COPY Shared/Shared.csproj Shared/
COPY Producer/Producer.csproj Producer/
RUN dotnet restore Producer/Producer.csproj
COPY Shared/ Shared/
COPY Producer/ Producer/
RUN dotnet publish Producer/Producer.csproj -c Release -o /app

FROM mcr.microsoft.com/dotnet/runtime:7.0
WORKDIR /app
COPY --from=build /app ./
ENTRYPOINT ["dotnet", "Producer.dll"]
