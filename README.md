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

All times, walking durations and tracks are illustrative. The app currently runs in the browser with a fixed clock. Live data, background alerts and AWS hosting are pending.
