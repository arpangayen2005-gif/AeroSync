# AeroSync

Run a fictional day at Kolkata (CCU). Dispatch flights, assign stands and runways, simulate weather, check passengers in, load bags and monitor the results. The day starts at 10:24 IST with 100 sample flights, two runways, ten terminal gates and two remote parking stands.

This is a local educational simulator. All flight data, airport geometry, fees, operations and passenger records are illustrative. Use made-up passenger details. It has no connection to an airport, airline or real passenger system.

## Start in Laragon on Windows

1. Extract the ZIP into `C:\laragon\www\`. Check that `C:\laragon\www\AeroSync\public\index.php` exists. If the path contains AeroSync twice, move the inner folder up one level.
2. In Laragon choose PHP 8.3 or 8.4 and click **Start All**. Run Apache and MySQL or MariaDB. The PHP extensions `pdo_mysql` and `session` must be enabled.
3. Open **http://localhost/AeroSync/public/** in Chrome or Edge. The app creates the `aerosync` database and six tables on first use. There is no SQL import, Composer install or npm build for the regular app.
4. Enter your name, email and a password of at least 10 characters. **Create admin & start** opens the overview and loads the demonstration data. Keep your login for later. The email is a local username. No email is sent.

The initial database settings assume **127.0.0.1**, port **3306**, username **root** and an empty password. Use these settings only on a private development machine. If yours differ, copy `app/config.php` to `app/local.php`, edit the copy and reload the page. The copy is excluded from Git. Use a fresh database dedicated to this project.

If your database account lacks CREATE DATABASE permission, create an empty database named `aerosync` in phpMyAdmin using utf8mb4. Set `create_database` to false in the local configuration. The app still needs permission to create tables and read and write rows. The schema lives in `app/schema.sql`.

### Alternate local start

With MySQL running, open Laragon Terminal inside the extracted AeroSync folder and run

```powershell
php -S 127.0.0.1:8080 -t public
```

Open **http://127.0.0.1:8080/** and keep the terminal open. Press Ctrl+C to stop it. Both startup methods use the same database when configured identically.

## Five-minute demonstration

1. **Overview** — Press the pause button beside Sim 1×. Open the activity bell, then select a cyan plane on the map to inspect it. Moving planes follow the simulation clock. The white aircraft occupy stands.
2. **New flight** — Choose Departure, use `AS101`, airline `Aero Sim`, city `Delhi`, airport `DEL`, Airbus A320 and zero passengers. Keep the suggested time and both Auto selections. On a fresh paused day the default departure is 11:09. After scheduling, inspect the allocated stand and runway.
3. **Ground ops** — Use **Go to check-in** from that flight. Enter a fictional passenger and a 12 kg bag. Issue a boarding pass. Print it or close the dialog to continue. Select **Baggage**, search for AS101 and advance the bag through Screened, Sorted and Loaded.
4. **Flights** — Search for AS101. Add 10 minutes of delay and choose Auto on both resources. Save and check its scheduled and estimated times. A conflict rejects the edit and leaves the previous schedule in place.
5. **Airfield** — Select 3D. Drag to orbit and use + or − to zoom. Switch back to 2D to pan the diagram and select aircraft. Select a stand or a runway below the map to see its movement list.
6. **Weather and clock** — Select Clear, then Rain. Inspect the delayed flights. Start the clock at 30× or use +5 min to move aircraft quickly. Select the activity bell for recent changes.
7. **Analytics** — Show the hourly charts, stand use, and estimated airport fees. Export the flight schedule as CSV. Use the moon icon to switch to the dark theme.

The account menu at the top right contains the simulation guide and sign-out button. **Reset demo day** requires an admin to type RESET. It replaces flights, passenger and bag records, and activity. Accounts remain. Export the schedule first if you need a copy. The CSV contains the entire board, including cancellations, and excludes passenger names.

## Operator access

Create accounts from **Account → Manage operators**. Use a separate browser profile or a private window to try another role. Disabling a user prevents the next authenticated request.

| Role | Permissions |
| --- | --- |
| Admin | All features, account management and resetting the day |
| Dispatcher | Flight changes, simulated weather, clock and shared views |
| Ground crew | Passenger records, check-in, bags and shared views |
| Viewer | Overview, airfield, board, activity, analytics and CSV |

## How the simulation works

- Each scheduled time represents a runway movement. An arrival approaches for 12 minutes, lands, taxis and holds a stand from minute +7 through +52. A departure holds a stand from −58 to −8 minutes. Its check-in window opens at −90 and closes at −23. Movements lock 12 minutes before arrival or 8 before departure.
- Each runway requires a five-minute separation. Stand intervals can touch at a boundary. Auto selects the least-used free resources. A MySQL row lock serializes reservations and a revision counter rejects stale writes. Taxi paths are visual approximations. There is no ground collision avoidance model.
- Switching to Rain, Fog or Storm applies a one-time delay of 10, 20 or 35 minutes respectively to editable movements in the coming hour. The allocator tries existing assignments, then other free resources, then later minutes up to a two-hour limit. Failure rolls back the whole change. Clearing the scenario leaves existing delays in place.
- The clock runs when authenticated clients refresh state. At 60×, one real second is one simulated minute. After all tabs are closed or inactive, catch-up is capped at 15 real seconds on the next request. The simulation stops at 23:59:59 IST. The day resets only on an admin request.
- The on-schedule percentage compares current estimates with the original schedule across all non-cancelled flights. It is a schedule measure. Estimated revenue counts ₹8,500 per movement plus ₹120 per passenger for non-cancelled movements whose runway time has passed. These are sample rates.
- Preloaded passenger totals reserve seats without generating a record for each person. Each named check-in adds one seat and optionally one checked bag of 1–32 kg. A generic six-seat row is used for every aircraft in this exercise. Bag stages are manual. Unloaded bags are marked missed after departure. The log panel shows the most recent 500 events.

## Implementation

| Location | Purpose |
| --- | --- |
| `app/airport.php` | PDO connection, clock, state transitions, simulation data, assignments and weather |
| `app/actions.php` | Role checks, validation, commands and role-specific snapshots |
| `app/schema.sql` | InnoDB tables for operators, simulation, flights, passengers, bags and activity |
| `public/api.php` | JSON API, PHP sessions, CSRF token handling and transactional updates |
| `public/assets/app.js` | Dashboard, filters, forms, printable passes, charts and CSV export |
| `public/assets/field.js` | Canvas-based map and shared movement paths |
| `public/assets/scene.js` | Three.js scene, camera, aircraft picking and 3D models |
| `tests/schedule.php` | Standalone scheduling checks |

After signing in, open `api.php?resource=flights` relative to the dashboard URL to inspect JSON. Other resources are `gates`, `runways`, `sim` and `feed`. A single flight can be selected by adding `&id=` followed by its numeric ID. The UI sends JSON POST operations with an X-CSRF header. Changes also include the latest revision. Passwords are hashed with PHP password_hash. Keep the service local and keep configuration files out of public hosting. The first person to open an uninitialized installation can create its admin.

### Optional WebSocket updates

The app refreshes shared state every three seconds by default. For immediate change signals between operators on the same PC, install Node.js 20 or later and run the bundled relay in another terminal from the project folder.

```powershell
node bin/relay.cjs
```

In `app/local.php` set `socket_url` to `ws://127.0.0.1:8097` and reload both windows. The relay accepts local development origins and carries only refresh signals. Browsers fetch data from the PHP API with their own session. Polling continues if the relay stops. No Node.js installation is needed for the normal three-second updates.

### Tests and troubleshooting

Run `php tests/schedule.php` from the project folder. The 15 checks do not access your database. For an integration check, run the demo above and try assigning two departures to the same stand at the same time. The second should be rejected.

| Symptom | Fix |
| --- | --- |
| 404 or directory listing | Verify the folder path in step 1 and open the public URL. Include the Apache port if it differs from 80. |
| Database unavailable | Start MySQL and verify the user, password, port and database permissions in the local config. Check the PHP error log. |
| Missing driver | Enable pdo_mysql in the active PHP configuration and restart Apache. |
| Session error | Use one hostname consistently. Check that cookies work and PHP session.save_path is writable. |
| 3D cannot start | Use a WebGL 2 browser with graphics acceleration enabled. The 2D map works independently. |
| Stand or runway conflict | Set both resource fields to Auto or try another time. A currently empty stand may have a reservation during the requested interval. |
| No flights open for check-in | Select or add a departure 24–90 minutes ahead, with a free seat, then pause the simulation. |

The local assets include Three.js, Chart.js, Lucide icons, Inter and IBM Plex Mono. License notices are in `public/assets/vendor/`. The optional ws package includes its license under `bin/vendor/ws/`. All fonts and scripts load locally.
