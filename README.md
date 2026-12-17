# Fog Mode

Fog Mode checks whether a traveller has time to change trains at Tikkurila on the way from Tampere to Helsinki Airport.

## Run locally

Use Node.js 24 and npm. Run `npm ci`, then `npm run dev`. Open the local URL printed by Vite.
Run `npm test` for the connection tests and `npm run build` for type checking and a production build.

## Try the simulator

The example starts with a seven-minute delay. The passenger has five minutes left for a five-minute walk and one minute of boarding time. The 18:22 service gives them nine minutes to spare.

1. Reduce the first delay to three minutes. The connection has three minutes spare.
2. Reset and delay the airport train by six minutes. The connection depends on that delay holding.
3. Select an old update. The next train is shown without claiming the passenger can reach it.
4. Cancel the connection. A confirmed cancellation takes precedence over uncertain timing.

The simulator uses a fixed clock and illustrative times and tracks. The railway API runs separately. Connecting it to the interface, background alerts and AWS hosting are pending.

## Railway API

Run `npm run api` in a separate terminal with Node.js 24. Open these GET endpoints in a browser. Replace the example date and train number with values from your search.

- [Passenger stations](http://127.0.0.1:3001/api/stations)
- [Tampere to Tikkurila](http://127.0.0.1:3001/api/trains?from=TPE&to=TKL&date=2026-12-17)
- [Tikkurila to Helsinki Airport](http://127.0.0.1:3001/api/trains?from=TKL&to=LEN&date=2026-12-17)
- [Train details by original departure date and number](http://127.0.0.1:3001/api/trains/2026-12-17/160)

Route searches return direct passenger services in scheduled departure order, including flagged cancellations. Use each result's date and number for details, especially on overnight journeys. Tracks are planned. Missing times are null. All timestamps are Unix milliseconds. Display them in Europe/Helsinki time.

The response contains `data` and `fetchedAt`. The latter describes when the server received the data, **not** when an estimate was made. The server shares concurrent requests and caches station metadata in memory for 24 hours. A failed provider request returns an error instead of an empty timetable.

Railway data from [Fintraffic / Digitraffic](https://www.digitraffic.fi/en/railway-traffic/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Fog Mode filters and reformats the source records.
