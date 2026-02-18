FROM mcr.microsoft.com/dotnet/sdk:7.0 AS build
WORKDIR /src
COPY Shared/Shared.csproj Shared/
COPY Consumer/Consumer.csproj Consumer/
RUN dotnet restore Consumer/Consumer.csproj
COPY Shared/ Shared/
COPY Consumer/ Consumer/
RUN dotnet publish Consumer/Consumer.csproj -c Release -o /app

FROM mcr.microsoft.com/dotnet/runtime:7.0
WORKDIR /app
COPY --from=build /app ./
ENTRYPOINT ["dotnet", "Consumer.dll"]
