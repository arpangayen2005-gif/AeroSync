<?php
declare(strict_types=1);

const GATES = ['A1', 'A2', 'A3', 'A4', 'A5', 'B1', 'B2', 'B3', 'B4', 'B5', 'P1', 'P2'];
const RUNWAYS = ['01L', '01R'];
const CAPACITY = ['Airbus A320' => 180, 'Airbus A321' => 216, 'Boeing 737' => 174, 'Embraer E190' => 96];
const WEATHER = ['Clear' => 0, 'Rain' => 10, 'Fog' => 20, 'Storm' => 35];
const ROLES = ['Admin', 'Dispatcher', 'Ground crew', 'Viewer'];
const START = 624; // Simulated minutes after midnight, IST.
const END_SECOND = 86399;

function ensure(bool $condition, string $message): void
{
    if (!$condition) {
        throw new DomainException($message);
    }
}
function db(): PDO
{
    global $config;
    $c = $config;
    if (!in_array('mysql', PDO::getAvailableDrivers(), true)) {
        throw new RuntimeException('mysql driver');
    }
    $dsn = "mysql:host={$c['host']};port={$c['port']};charset=utf8mb4";
    $name = $c['database'];
    if (!preg_match('/^[a-zA-Z0-9_]+$/D', $name)) {
        throw new RuntimeException('database name');
    }
    $options = [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ];
    try {
        $db = new PDO("$dsn;dbname=$name", $c['user'], $c['password'], $options);
    } catch (PDOException $e) {
        if (!$c['create_database'] || ($e->errorInfo[1] ?? null) != 1049) {
            throw $e;
        }
        $db = new PDO($dsn, $c['user'], $c['password'], $options);
        $db->exec("CREATE DATABASE IF NOT EXISTS `$name` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
        $db->exec("USE `$name`");
    }
    return $db;
}
function query(string $sql, array $values = []): PDOStatement
{
    global $pdo;
    $stmt = $pdo->prepare($sql);
    $stmt->execute($values);
    return $stmt;
}
function install(): void
{
    global $pdo;
    try {
        if (query('SELECT id FROM simulation WHERE id=1')->fetch()) {
            return;
        }
    } catch (PDOException $e) {
        if (($e->errorInfo[1] ?? 0) != 1146) {
            throw $e;
        }
    }
    foreach (explode(';', file_get_contents(__DIR__ . '/schema.sql')) as $sql) {
        if (trim($sql) !== '') {
            $pdo->exec($sql);
        }
    }
    query("INSERT IGNORE INTO simulation VALUES (1,?, ?,0,'Clear',0,?)", [START * 60, time(), date('Y-m-d')]);
}
function hhmm(int $t): string
{
    return sprintf('%02d:%02d', intdiv($t, 60), $t % 60);
}
function logEvent(int $t, string $kind, string $title, string $detail, string $actor = 'System'): void
{
    query('INSERT INTO activity(moment,kind,title,detail,actor) VALUES (?,?,?,?,?)', [
        $t,
        $kind,
        $title,
        $detail,
        $actor,
    ]);
}
function gateTimes(array $f): array
{
    $t = $f['eta'];
    return $f['direction'] === 'Arrival' ? [$t + 7, $t + 52] : [$t - 58, $t - 8];
}
function milestones(array $f): array
{
    return $f['direction'] === 'Arrival'
        ? [-12 => 'Approaching', 0 => 'Landed', 2 => 'Taxiing in', 7 => 'At gate', 52 => 'Completed']
        : [-90 => 'Check-in', -23 => 'Boarding', -8 => 'Taxiing out', -2 => 'Taking off', 0 => 'Departed'];
}
function phase(array $f, int $now): string
{
    if ($f['cancelled']) {
        return 'Cancelled';
    }
    $status = 'Scheduled';
    foreach (milestones($f) as $relative => $s) {
        if ($now >= $f['eta'] + $relative) {
            $status = $s;
        }
    }
    return $status;
}
function movable(array $f, int $now): bool
{
    return !$f['cancelled'] && $f['eta'] - $now > ($f['direction'] === 'Arrival' ? 12 : 8);
}
// A runway needs five minutes between movements. A stand cannot be reserved twice.
// Auto chooses a free resource with the fewest previous assignments.
function assignSlot(array $f, array $all, string $gate = '', string $runway = '', bool $shift = false): array
{
    ensure(!$gate || in_array($gate, GATES, true), 'Choose a valid stand.');
    ensure(!$runway || in_array($runway, RUNWAYS, true), 'Choose a valid runway.');
    $load = array_fill_keys(array_merge(GATES, RUNWAYS), 0);
    foreach ($all as $other) {
        if (!$other['cancelled']) {
            $load[$other['gate']]++;
            $load[$other['runway']]++;
        }
    }
    asort($load);
    $last = min(1439, $f['eta'] + ($shift ? 120 : 0));
    for (; $f['eta'] <= $last; $f['eta']++) {
        $available = $load;
        [$start, $end] = gateTimes($f);
        foreach ($all as $other) {
            if ($other['cancelled']) {
                continue;
            }
            [$a, $b] = gateTimes($other);
            if ($a < $end && $b > $start) {
                unset($available[$other['gate']]);
            }
            if (abs($other['eta'] - $f['eta']) < 5) {
                unset($available[$other['runway']]);
            }
        }
        $g = array_intersect(array_keys($available), $gate ? [$gate] : GATES);
        $r = array_intersect(array_keys($available), $runway ? [$runway] : RUNWAYS);
        if ($g && $r) {
            return array_merge($f, ['gate' => reset($g), 'runway' => reset($r)]);
        }
    }
    throw new DomainException(
        'Slot conflict or end of day. Try Auto for both resources or a different time.',
    );
}
function storeFlight(array $f): int
{
    global $pdo;
    $fields = [
        'code',
        'carrier',
        'direction',
        'city',
        'airport',
        'aircraft',
        'scheduled',
        'eta',
        'gate',
        'runway',
        'pax',
        'cancelled',
        'reason',
    ];
    $set = implode('=?,', $fields) . '=?';
    $values = array_map(fn($k) => $f[$k], $fields);
    if (isset($f['id'])) {
        query("UPDATE flights SET $set WHERE id=?", array_merge($values, [$f['id']]));
        return $f['id'];
    }
    query("INSERT INTO flights SET $set", $values);
    return (int) $pdo->lastInsertId();
}
function addPassenger(array $f, string $name, int $kg, int $now, int $stage = 0): string
{
    global $pdo;
    ensure(
        $f['direction'] === 'Departure' &&
            !$f['cancelled'] &&
            $f['eta'] - $now > 23 &&
            $f['eta'] - $now <= 90,
        'Check-in opens 90 minutes before departure and closes at boarding, 23 minutes before departure.',
    );
    ensure($f['pax'] < CAPACITY[$f['aircraft']], 'This flight is full.');
    $index = $f['pax'];
    $seat = intdiv($index, 6) + 1 . 'ABCDEF'[$index % 6];
    $ref = strtoupper(bin2hex(random_bytes(4)));
    query('INSERT INTO passengers (flight_id,full_name,seat,ref,checked_at) VALUES (?,?,?,?,?)', [
        $f['id'],
        $name,
        $seat,
        $ref,
        $now,
    ]);
    $id = $pdo->lastInsertId();
    if ($kg > 0) {
        query('INSERT INTO bags(passenger_id,tag,kg,stage) VALUES (?,?,?,?)', [
            $id,
            'CC' . strtoupper(bin2hex(random_bytes(4))),
            $kg,
            $stage,
        ]);
    }
    query('UPDATE flights SET pax=pax+1 WHERE id=?', [$f['id']]);
    return $ref;
}
function allFlights(): array
{
    return query('SELECT * FROM flights ORDER BY eta,id')->fetchAll();
}
function getFlight(int $id): array
{
    $f = query('SELECT * FROM flights WHERE id=?', [$id])->fetch();
    ensure((bool) $f, 'Flight no longer exists.');
    return $f;
}
function recordTransitions(array $flights, int $before, int $now): void
{
    $events = [];
    foreach ($flights as $f) {
        if ($f['cancelled']) {
            continue;
        }
        foreach (milestones($f) as $offset => $status) {
            $t = $f['eta'] + $offset;
            if ($t > $before && $t <= $now) {
                $events[] = [
                    $t,
                    $f['direction'],
                    $f['code'] . ' · ' . $status,
                    $f['city'] . ' · Stand ' . $f['gate'] . ' · RWY ' . $f['runway'],
                ];
            }
        }
    }
    sort($events);
    foreach ($events as $args) {
        logEvent(...$args);
    }
}
function resetDay(array &$sim): void
{
    foreach (['activity', 'flights'] as $table) {
        query("DELETE FROM $table");
    }
    $sim['sim_second'] = START * 60;
    $sim['speed'] = 1;
    $sim['day_label'] = date('Y-m-d');
    $sim['weather'] = 'Clear';
    $routes = [
        ['Delhi', 'DEL'],
        ['Mumbai', 'BOM'],
        ['Bengaluru', 'BLR'],
        ['Chennai', 'MAA'],
        ['Singapore', 'SIN'],
        ['Dubai', 'DXB'],
        ['Hyderabad', 'HYD'],
        ['Guwahati', 'GAU'],
        ['Bangkok', 'BKK'],
        ['Pune', 'PNQ'],
        ['Jaipur', 'JAI'],
        ['Kochi', 'COK'],
        ['Dhaka', 'DAC'],
        ['Ahmedabad', 'AMD'],
    ];
    $carriers = [
        ['6E', 'IndiGo'],
        ['AI', 'Air India'],
        ['SG', 'SpiceJet'],
        ['IX', 'Air India Express'],
        ['QP', 'Akasa Air'],
    ];
    $times = array_merge(
        range(360, 560, 10),
        [571, 580, 588, 596, 605, 612, 620, 625, 631, 638, 644, 654, 663, 671, 678, 687],
        range(695, 1315, 10),
    );
    $all = [];
    foreach ($times as $i => $t) {
        [$city, $airport] = $routes[($i * 3 + 1) % count($routes)];
        [$prefix, $carrier] = $carriers[($i * 3 + 2) % 5];
        $dir = $i % 2 === 0 ? 'Arrival' : 'Departure';
        $model = array_keys(CAPACITY)[($i + 2) % 4];
        $delay = in_array($i % 17, [1, 5, 8]) ? [10, 20, 25][$i % 3] : 0;
        $f = [
            'code' => $prefix . (106 + 13 * $i),
            'carrier' => $carrier,
            'direction' => $dir,
            'city' => $city,
            'airport' => $airport,
            'aircraft' => $model,
            'scheduled' => $t - $delay,
            'eta' => $t,
            'pax' => (int) ((CAPACITY[$model] * (65 + (($i * 7) % 27))) / 100),
            'cancelled' => 0,
            'reason' => $delay ? 'Late inbound aircraft' : '',
        ];
        $f = assignSlot(
            $f,
            $all,
            ['A1', 'A2', 'A3', 'A4', 'B1', 'B2', 'B3', 'B4', 'P1', 'P2'][($i * 3 + 1) % 10],
            RUNWAYS[$i % 2],
        );
        $f['id'] = storeFlight($f);
        $all[] = $f;
    }
    $names = [
        'Riya Sen',
        'Kabir Rao',
        'Meera Das',
        'Tara Roy',
        'Dev Shah',
        'Neha Pal',
        'Avi Bose',
        'Dia Paul',
    ];
    $j = 0;
    foreach ($all as $f) {
        if ($f['direction'] !== 'Departure' || $f['eta'] < START - 30 || $f['eta'] > START + 74) {
            continue;
        }
        for ($k = 0; $k < 2; $k++) {
            $at = min(START - 3 - $k, $f['eta'] - 39 - $k);
            addPassenger(getFlight($f['id']), $names[$j % 8], 9 + $j, $at, min(3, intdiv(START - $at, 12)));
            $j++;
        }
    }
    logEvent(360, 'System', 'Day initialized', 'Kolkata · CCU');
    recordTransitions($all, 360, START);
}
function advance(array &$sim): void
{
    $old = $sim['sim_second'];
    // Cap idle catch-up so a demo left overnight resumes near its last state.
    $elapsed = min(15, max(0, time() - $sim['updated_at']));
    $sim['sim_second'] = min(END_SECOND, $old + $elapsed * $sim['speed']);
    if ($sim['sim_second'] === END_SECOND) {
        $sim['speed'] = 0;
    }
    if (intdiv($old, 60) !== intdiv($sim['sim_second'], 60)) {
        recordTransitions(allFlights(), intdiv($old, 60), intdiv($sim['sim_second'], 60));
    }
}
function saveClock(array $s): void
{
    query(
        'UPDATE simulation SET sim_second=?,updated_at=?,speed=?,weather=?,revision=?,day_label=? WHERE id=1',
        [$s['sim_second'], time(), $s['speed'], $s['weather'], $s['revision'], $s['day_label']],
    );
}
function changeWeather(array &$sim, string $weather, int $now): int
{
    ensure(isset(WEATHER[$weather]), 'Unknown weather.');
    $sim['weather'] = $weather;
    $delay = WEATHER[$weather];
    if (!$delay) {
        return 0;
    }
    $reserved = [];
    $pending = [];
    foreach (allFlights() as $f) {
        if (movable($f, $now) && $f['eta'] <= $now + 60) {
            $pending[] = $f;
        } else {
            $reserved[] = $f;
        }
    }
    foreach ($pending as $f) {
        $f['eta'] += $delay;
        $f['reason'] = $weather . ' disruption';
        try {
            $f = assignSlot($f, $reserved, $f['gate'], $f['runway']);
        } catch (DomainException) {
            $f = assignSlot($f, $reserved, '', '', true);
        }
        storeFlight($f);
        $reserved[] = $f;
    }
    return count($pending);
}
