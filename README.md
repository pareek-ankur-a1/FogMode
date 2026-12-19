# Fog Mode

[Open Fog Mode](https://main.d7k869l2pzuqi.amplifyapp.com/) · [Try the simulator](https://main.d7k869l2pzuqi.amplifyapp.com/#/simulator)

Fog Mode helps passengers check a two-train connection in Finland. It accounts for delays, walking between platforms and boarding time, then suggests a later train when available.

[Planner preview](docs/planner.png) · [Trip overview](docs/overview.png) · [Mobile overview](docs/mobile-overview.png)

## Run locally

Use Node.js 24 and npm. Run `npm ci`, then `npm run dev`. Open the local URL printed by Vite.
Run `npm test` for offline tests and `npm run build` for type checking and a production build. Stop Vite before running `npm ci` again on Windows.

## Choose a journey

The planner has four pages. Use the completed steps or the browser's Back button to revise a choice. The current plan stays in this tab's session storage so a refresh can restore the selection. Saving a trip for background checks is a separate action.

1. **Route** — Select **Use example route** or enter three station names or codes. Choose the travel date and select **Find trains**.
2. **First train** — Pick the train to your interchange. Trains already in progress are included for riders on board.
3. **Connecting train** — Choose a later departure. The search uses the arrival date in Helsinki. Select **Next day** for overnight options.
4. **Overview** — Check the warning, transfer timeline and suggested backup. Expand **Timetable details** for source times. Use **Change** to revise either train.

**Saved trip** opens the background status, alerts and notification settings. **Simulator** opens a separate sample trip. Use **Planner** to return to your selection. These pages use hash URLs so browser navigation works on static hosting. The URLs contain no journey tokens.

The scheduled gap excludes walking and boarding. The assessment subtracts your estimated walk and one minute to board. Each backup gets its own track-based estimate. Only later services on the selected connection date are considered. **Use this train** changes the selection without booking a ticket.

### Platform changes

Track groups follow HSL's [Tikkurila map](https://staticfiles.hsl.fi/globalassets/matkustaminen/tulostettavat-aikataulut-ja-kartat/juna-asemat/tikkurila_700x1000_hsl_15062026.pdf) and [Pasila map](https://staticfiles.hsl.fi/globalassets/matkustaminen/tulostettavat-aikataulut-ja-kartat/juna-asemat/pasila_700x1000_07112026.pdf). Fog Mode assumes 2 minutes for the same track, 3 for the opposite side of one platform, 5 for changing platforms and 7 for crossing three or more platform positions. Other stations and missing or unmapped tracks use 7 minutes. These are illustrative walking estimates. Actual tracks, accessible routes and lift availability require local confirmation.

Heavy luggage adds 2 minutes and extra time adds 3 minutes. A custom walk replaces the estimate for all trains. In the simulator, change the connecting track from 5 to 3 to see how a shared platform affects the margin.

### Monitoring and alerts

Choosing both trains starts checks in this tab. Keep the page open. Browsers may delay checks in inactive tabs. Fog Mode checks every minute, or every two minutes for an on-track journey more than 30 minutes from the decision deadline. **Pause** stops automatic requests and alerts. **Resume** checks both legs immediately. **Refresh times** also works while paused.

The deadline is the scheduled departure (or an earlier estimate) minus the walk and one minute for boarding. The panel shows the current assessment immediately. The ten most recent alerts for this connection follow these rules.

- A negative margin triggers an immediate warning with a backup when available.
- A tight connection needs two checks at least one minute apart unless the deadline is within ten minutes.
- Missing information triggers a caution near the deadline or after a previous risk warning. The clock still advances during an outage.
- A recovery needs two fresh checks at least a minute apart, each with five minutes or more spare. Schedule-only data cannot confirm recovery.
- Changed planned tracks and replacement of a previously recommended backup can generate updates. Repeated warnings are suppressed until escalation or confirmed recovery.
- Confirmed cancellation or departure ends automatic checks. If departure stays unconfirmed, monitoring expires one hour after the later of scheduled and estimated departure. Selecting a different connection starts a new history.

Each leg shows when it was fetched. Prediction generation times are unavailable, so Fog Mode tracks how long each estimate has been observed unchanged in this session. After 90 seconds it adds a minute of caution for an aging arrival or discounts up to one minute of outgoing delay. After three minutes it withholds the margin. A failed check keeps the previous data visible. Schedule-based results are labelled projected.

### Background checks

Run `npm run dev:aws` to use the local planner with the live Sydney API. This sends API requests to the deployed service and uses AWS resources. Regular `npm run dev` uses the local Node process and forgets saved journeys when it restarts.

1. Select a connection departing within 24 hours and choose your walking preference.
2. Choose **Save for background checks**. The server checks both trains against the timetable and the planner opens **Saved trip**.
3. Optionally enable notifications. Close the tab for two or three minutes. Reopen the same site in the same browser profile and check **Last checked** and the alert history.
4. Choose **Stop and remove** to delete the saved journey. Pausing the tab or changing its trains or walking preference leaves the saved journey unchanged. Remove and save again to replace it.

The planner stores a random access token and slot number in local storage. Treat the token as private. Clearing browser storage loses access. The server stores the two train selections, walking preference, timing observations and up to ten alerts. Background checks do not collect GPS. A saved journey can use recent community reports from other riders.

EventBridge Scheduler invokes the existing Lambda every minute, including when idle. It reads the dedicated Watches table, shares identical route requests within each run and uses the browser's assessment and alert rules. A conditional write prevents late results from overwriting newer checks or restoring deleted journeys. The background history starts when saved and may differ from this tab's earlier observations. Checks can be delayed. The panel flags checks older than three minutes.

The public demo supports 16 saved journeys across all users, one per browser origin. It uses a bounded table scan each minute. This limit controls background work but does not prevent anonymous users from filling the slots. For larger deployments, partition work by due time and queue batches. Checks end on cancellation, confirmed departure or expiry, with a hard cutoff four hours after scheduled departure. Ended results remain readable for one hour after the final check, then DynamoDB TTL handles physical deletion.

### Web Push notifications

After saving a journey, choose **Enable notifications** and allow browser notifications. Use HTTPS or localhost. On iPhone, launch the site from the Home Screen. Enabling sends a confirmation with the last known state. New saved alerts can arrive with the tab closed. Selecting a notification opens the planner. The simulator never sends push messages.

The browser's push endpoint and encryption keys are stored with the journey. Do not share them. Notifications can reveal train details on a lock screen. **Turn off notifications** detaches this journey while keeping background monitoring active. **Stop and remove** deletes the journey. Neither action revokes the site's browser permission. A message already in transit may still arrive. Clearing local storage alone does not stop server checks.

Lambda sends encrypted Web Push through supported browser push services. Delivery is best effort. The browser, network or OS may delay or suppress alerts. Messages expire after 90 seconds at the provider. Failed sends leave the in-app history intact. Expired endpoints are removed on a 404 or 410 response. Re-enable to reconnect. No external notification is required to use the planner.

For a new deployment, set the intended AWS profile and run `node scripts/setup-push.mjs` once before enabling notifications. This creates the Sydney SecureString parameter `/fog-mode/push` and preserves an existing signing key. The parameter is outside the stack and must be managed separately. The local API generates temporary keys. Use `npm run dev:aws` for persistent signing keys and server checks.

## Community tracking

On the overview, expand **Share train progress** and confirm you are riding the first train. **Start sharing** requests location access on HTTPS or localhost. GPS is off by default. Leave the page visible. Denying access does not affect ordinary railway checks. **Stop sharing**, collapsing the sharing panel, leaving the overview, pausing monitoring or changing the connection ends the watch. It also ends on confirmed arrival or when monitoring ends.

The browser keeps up to 30 minutes of GPS observations in memory. Coordinates stay on the device. After two qualifying station visits it sends a dated train ID, the scheduled time at the last stop, observation time, inferred delay and random session ID to the same-origin `/api/community` endpoint. This can reveal train progress. The server returns only combined timing, session count and confidence for downstream stops, including when a different passenger is connecting to the train. It accepts a single session with low confidence.

Stopping requests withdrawal. Other pages recheck every 30 seconds. The browser uses the location estimate only when an official estimate is unavailable or stale. Sessions are anonymous and can be fabricated. Treat this as a prototype.

### AWS backend

Local development keeps reports in one Node process by default. Tests use a local DynamoDB emulator without AWS credentials. Lambda requires a shared table. The [SAM template](infra/reports.json) provisions the on-demand table, a Node.js 24 function and an HTTP API. The function can write and delete reports and query the ByTrain index. It uses the same request validation as the local server.

Run `npm run build:api` to bundle the function locally. For deployment, install the AWS SAM CLI and configure the hackathon AWS profile. From the repository root run the following commands. Review the change set before confirming. Deployment creates billable resources and public endpoints. The gateway targets 10 requests per second per route with bursts of 20. Throttling does not cap spending or authenticate contributors.

```sh
npm run build:api
sam validate --lint --template-file infra/reports.json --region ap-southeast-2 --profile hackathon
sam deploy --template-file infra/reports.json --stack-name fog-mode --region ap-southeast-2 --profile hackathon --resolve-s3 --capabilities CAPABILITY_IAM --confirm-changeset
```

Open the CloudFormation stack outputs and append `/stations` to `ApiUrl` to check the deployed API. To connect the local server to the deployed table, set server environment variables `FOG_REPORTS_TABLE` to the ReportsTable output, `AWS_REGION=ap-southeast-2` and `AWS_PROFILE=hackathon` before startup.

#### Update the existing Sydney stack

The hackathon deployment uses a private S3 bucket and a dedicated CloudFormation execution role. Automatic SAM bucket creation failed during the first deployment. For this stack, use the steps below instead of creating another bucket. Get the bucket name from the stack's processed template under the Lambda function's `Code.S3Bucket`. Set `FOG_ARTIFACT_BUCKET` in PowerShell to that name. Never use the deployment role for application requests.

```powershell
$env:AWS_PROFILE = 'hackathon'
$env:AWS_REGION = 'ap-southeast-2'
if (!$env:FOG_ARTIFACT_BUCKET) { throw 'Set FOG_ARTIFACT_BUCKET to the existing private bucket' }
$role = aws cloudformation describe-stacks --stack-name fog-mode --query 'Stacks[0].RoleARN' --output text
if ($LASTEXITCODE -or $role -notlike '*/FogModeSydneyDeployment') { throw 'Check the project and stack role' }
npm.cmd run build:api
if ($LASTEXITCODE) { throw 'Lambda build failed' }
aws cloudformation package --template-file infra/reports.json --s3-bucket $env:FOG_ARTIFACT_BUCKET --output-template-file .aws-sam/packaged.yaml
if ($LASTEXITCODE) { throw 'Packaging failed' }
aws cloudformation deploy --stack-name fog-mode --template-file .aws-sam/packaged.yaml --role-arn $role --capabilities CAPABILITY_IAM --no-execute-changeset
```

Review the proposed changes in the CloudFormation console before executing the change set. New resource types or replacements may need additional deployment permissions. Wait for the stack update to complete before testing.

#### Verify a deployment

Run these commands in PowerShell from the repository root. They read the API URL from the [Sydney CloudFormation stack](https://ap-southeast-2.console.aws.amazon.com/cloudformation/home?region=ap-southeast-2#/stacks) and exercise the deployed routes.

```powershell
$api = aws cloudformation describe-stacks --stack-name fog-mode --profile hackathon --region ap-southeast-2 --query "Stacks[0].Outputs[?OutputKey=='ApiUrl'].OutputValue | [0]" --output text
npm.cmd run smoke:api -- $api
```

The live check requests stations, both example timetables for today's Helsinki date, individual train details and an invalid search. The railway check depends on Digitraffic availability and scheduled services. A separate check writes one synthetic observation for a fictional 2099 train, checks duplicate rejection and the aggregate, then requests withdrawal and verifies removal. No GPS data is used. These requests consume AWS resources. The regular `npm test` suite stays offline.

In CloudFormation, open **fog-mode → Resources** to inspect the Lambda function, HTTP API and reports table. For an existing private deployment bucket in Sydney, replace `--resolve-s3` with `--s3-bucket <bucket-name>` in the deploy command. Keep all four S3 Block Public Access settings enabled. The API is publicly accessible, so use sample data for demos and monitor AWS usage. The dashboard budget does not enforce a spending limit.

Each session has one row. Conditional writes reject older or repeated observations. The ByTrain index groups observations by dated train and time. Index updates can lag briefly after submission or withdrawal. Queries ignore observations older than two minutes even though [DynamoDB TTL cleanup](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/TTL.html) can take days. If a query exceeds 500 fresh reports or returns a partial page, Fog Mode withholds the estimate to avoid counting an incomplete majority. A database outage leaves the railway API available.

The estimator needs the complete dated train run, station coordinates and session observations. It looks for movement between successive scheduled stops before the interchange. It cannot estimate a departure at the origin or prove which train a device is on. One valid session gives low confidence. Multiple consistent sessions give moderate confidence. Counts represent sessions, not verified passengers.

- Accept fixes within 250 m of a station with reported accuracy of 75 m or better. Look back up to 30 minutes for the preceding stop. The arrival observation expires after two minutes.
- Carry the observed delay forward using the scheduled remaining travel time. Count each session once. Require a strict majority with delays spanning at most one minute. Output only aggregate timing and confidence metadata.
- Prefer confirmed events and usable official predictions. Add four minutes of caution to a low-confidence arrival or two for moderate confidence. For departures, subtract up to that allowance from the inferred delay. An inferred outbound delay cannot produce an all-clear. Community estimates cannot confirm recovery.

These thresholds are prototype assumptions. Observations can be sparse or misleading on parallel routes, and multiple sessions can belong to one person.

## Try the simulator

The example starts with a seven-minute delay. The passenger has five minutes left for a five-minute walk and one minute of boarding time. The 18:22 service gives them nine minutes to spare.

1. Reduce the first delay to three minutes. The connection has three minutes spare.
2. Reset, then select **Connecting train outage** under **Official updates**. With no reports, the connection is uncertain.
3. Switch **Simulated GPS reports** to one rider, then three riders. The delay estimate is ten minutes. Watch the confidence and margin change. The connection still depends on an unconfirmed delay.
4. Select **Both trains updated** to restore official timing. Choose **First train outage** to try an eight-minute inbound delay.
5. Cancel the connection. A confirmed cancellation takes precedence over uncertain timing.

The simulator runs synthetic observations through the same estimator without using real GPS or posting reports. It uses a fixed clock and illustrative times and tracks. It does not generate journey alerts.

## Publish the website

AWS Amplify Hosting serves the frontend in Sydney. A 200 rewrite sends `/api/<*>` to the stack's `ApiUrl` followed by `/<*>`. Update that rule if the gateway changes. The Amplify app is managed separately from the SAM stack. Git pushes do not publish the website.

To update the existing live site, run `npm ci` and `npm test` from the repository root, then run `./scripts/publish-site.ps1` in Windows PowerShell with the hackathon AWS profile. The script builds the site, uploads the public files and waits for Amplify. Verify the example route and simulator after publishing.

## Railway API

To test the standalone API separately, run `npm run api` with Node.js 24. Open these GET endpoints in a browser. Replace the example date and train number with values from your search.

- [Passenger stations](http://127.0.0.1:3001/api/stations)
- [Tampere to Tikkurila](http://127.0.0.1:3001/api/trains?from=TPE&to=TKL&date=2026-12-17)
- [Tikkurila to Helsinki Airport](http://127.0.0.1:3001/api/trains?from=TKL&to=LEN&date=2026-12-17)
- [Train details by original departure date and number](http://127.0.0.1:3001/api/trains/2026-12-17/160)

Route searches return direct passenger services in scheduled departure order, including flagged cancellations. Use each result's date and number for details, especially on overnight journeys. Tracks are planned. Missing times are null. All timestamps are Unix milliseconds. Display them in Europe/Helsinki time.

The response contains `data` and `fetchedAt`. The latter describes when the server received the data, **not** when an estimate was made. The server shares concurrent requests and caches station metadata in memory for 24 hours. A failed provider request returns an error instead of an empty timetable.

Railway data from [Fintraffic / Digitraffic](https://www.digitraffic.fi/en/railway-traffic/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Fog Mode filters and reformats the source records.
