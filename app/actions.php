<?php
declare(strict_types=1);

function field(string $key, int $max = 60): string
{
    global $in;
    $s = trim($in[$key] ?? '');
    ensure($s !== '' && strlen($s) <= $max, "Enter a valid $key (up to $max bytes).");
    return $s;
}
function number(string $key, int $min, int $max): int
{
    global $in;
    $n = filter_var($in[$key] ?? null, FILTER_VALIDATE_INT);
    ensure($n !== false && $n >= $min && $n <= $max, "Enter $key between $min and $max.");
    return $n;
}
function emailInput(): string
{
    $email = strtolower(field('email', 160));
    ensure((bool) filter_var($email, FILTER_VALIDATE_EMAIL), 'Enter a valid email.');
    return $email;
}
function createUser(string $role): int
{
    global $pdo, $in;
    ensure(in_array($role, ROLES, true), 'Invalid role.');
    $pass = $in['password'] ?? '';
    ensure(strlen($pass) >= 10 && strlen($pass) <= 72, 'Password must be 10 to 72 bytes long.');
    $email = emailInput();
    ensure(!query('SELECT id FROM operators WHERE email=?', [$email])->fetch(), 'Email already in use.');
    query('INSERT INTO operators(display_name,email,pass_hash,role) VALUES (?,?,?,?)', [
        field('name'),
        $email,
        password_hash($pass, PASSWORD_DEFAULT),
        $role,
    ]);
    return (int) $pdo->lastInsertId();
}
function action(string $action, array &$sim, array $u): array
{
    global $in;
    $role = $u['role'];
    $admin = $role === 'Admin';
    $ops = $admin || $role === 'Dispatcher';
    $ground = $admin || $role === 'Ground crew';
    $now = intdiv($sim['sim_second'], 60);
    $actor = $u['display_name'];
    $result = [];
    $deny = 'Your role does not allow this change.';
    switch ($action) {
        case 'speed':
            ensure($ops, $deny);
            $rate = number('speed', 0, 60);
            ensure(in_array($rate, [0, 1, 10, 30, 60], true), 'Invalid speed.');
            ensure($sim['sim_second'] < END_SECOND, 'End of day. Ask an admin to reset the simulation.');
            $sim['speed'] = $rate;
            logEvent(
                $now,
                'Clock',
                $rate ? "Clock running at {$rate}×" : 'Clock paused',
                'Simulation controls',
                $actor,
            );
            break;
        case 'skip':
            ensure($ops, $deny);
            $by = number('minutes', 1, 60);
            $sim['sim_second'] = min(END_SECOND, $sim['sim_second'] + 60 * $by);
            $next = intdiv($sim['sim_second'], 60);
            recordTransitions(allFlights(), $now, $next);
            if ($sim['sim_second'] === END_SECOND) {
                $sim['speed'] = 0;
            }
            logEvent($next, 'Clock', 'Clock advanced', hhmm($now) . ' → ' . hhmm($next), $actor);
            break;
        case 'weather':
            ensure($ops, $deny);
            $weather = field('weather');
            ensure($weather !== $sim['weather'], 'This weather is already active.');
            $n = changeWeather($sim, $weather, $now);
            logEvent($now, 'Weather', "Weather · $weather", "$n flights rescheduled", $actor);
            $result['message'] = "$weather applied · $n flights rescheduled";
            break;
        case 'create':
            ensure($ops, $deny);
            $code = strtoupper(field('code', 6));
            ensure(
                (bool) preg_match('/^[A-Z0-9]{2}[0-9]{1,4}$/D', $code),
                'Use an airline prefix and 1–4 digits, e.g. AI204.',
            );
            ensure(
                !query('SELECT code FROM flights WHERE code=?', [$code])->fetch(),
                'Flight number already in use.',
            );
            $dir = field('direction');
            ensure(in_array($dir, ['Arrival', 'Departure'], true), 'Invalid flight direction.');
            $port = strtoupper(field('airport', 3));
            ensure(
                (bool) preg_match('/^[A-Z]{3}$/D', $port) && $port !== 'CCU',
                'Enter another airport’s three-letter code.',
            );
            $type = field('aircraft');
            ensure(isset(CAPACITY[$type]), 'Unknown aircraft.');
            $t = number('minute', $now + 13, 1439);
            $f = [
                'code' => $code,
                'carrier' => field('carrier', 42),
                'direction' => $dir,
                'city' => field('city', 50),
                'airport' => $port,
                'aircraft' => $type,
                'scheduled' => $t,
                'eta' => $t,
                'pax' => number('pax', 0, CAPACITY[$type]),
                'cancelled' => 0,
                'reason' => '',
            ];
            $f = assignSlot($f, allFlights(), $in['gate'] ?? '', $in['runway'] ?? '');
            $result['flight'] = storeFlight($f);
            logEvent(
                $now,
                'Schedule',
                "$code scheduled",
                hhmm($t) . ' · ' . $f['gate'] . ' · RWY ' . $f['runway'],
                $actor,
            );
            break;
        case 'update':
        case 'cancel':
            ensure($ops, $deny);
            $f = getFlight((int) ($in['id'] ?? 0));
            ensure(movable($f, $now), 'This movement is locked, cancelled or finished.');
            if ($action === 'cancel') {
                $f['cancelled'] = 1;
                $f['reason'] = 'Operations decision';
                logEvent($now, 'Alert', $f['code'] . ' cancelled', $f['city'] . ' · Stand released', $actor);
            } else {
                $delay = number('delay', 0, 180);
                $f['eta'] += $delay;
                if ($delay) {
                    $f['reason'] = 'Operations delay';
                }
                $others = array_filter(allFlights(), fn($x) => $x['id'] !== $f['id']);
                $f = assignSlot($f, $others, $in['gate'] ?? '', $in['runway'] ?? '');
                $detail = hhmm($f['eta']) . ' · ' . $f['gate'] . ' · RWY ' . $f['runway'];
                logEvent(
                    $now,
                    $delay ? 'Alert' : 'Schedule',
                    $f['code'] . ($delay ? " delayed {$delay}m" : ' reassigned'),
                    $detail,
                    $actor,
                );
            }
            storeFlight($f);
            break;
        case 'checkin':
            ensure($ground, $deny);
            $f = getFlight((int) ($in['id'] ?? 0));
            $result['ref'] = addPassenger($f, field('name'), number('kg', 0, 32), $now);
            logEvent($now, 'Passenger', 'Passenger checked in', $f['code'] . ' · ' . $result['ref'], $actor);
            break;
        case 'scan':
            ensure($ground, $deny);
            $bag = query(
                'SELECT b.*,f.code,f.cancelled,f.eta FROM bags b JOIN passengers p ON b.passenger_id=p.id JOIN flights f ON p.flight_id=f.id WHERE b.id=?',
                [(int) ($in['id'] ?? 0)],
            )->fetch();
            ensure(
                $bag && !$bag['cancelled'] && $bag['eta'] > $now && $bag['stage'] < 3,
                'Bag is no longer open for scanning.',
            );
            $stage = $bag['stage'] + 1;
            query('UPDATE bags SET stage=? WHERE id=?', [$stage, $bag['id']]);
            logEvent(
                $now,
                'Baggage',
                $bag['tag'] . ' · ' . ['Accepted', 'Screened', 'Sorted', 'Loaded'][$stage],
                $bag['code'],
                $actor,
            );
            break;
        case 'user':
            ensure($admin, $deny);
            createUser(field('role'));
            logEvent($now, 'System', 'Operator created', field('name') . ' · ' . field('role'), $actor);
            break;
        case 'toggle':
            ensure($admin, $deny);
            $id = (int) ($in['id'] ?? 0);
            ensure($id !== $u['id'], 'You cannot disable your own account.');
            $target = query('SELECT * FROM operators WHERE id=?', [$id])->fetch();
            ensure((bool) $target, 'Operator not found.');
            query('UPDATE operators SET enabled=1-enabled WHERE id=?', [$id]);
            logEvent(
                $now,
                'System',
                $target['enabled'] ? 'Operator disabled' : 'Operator enabled',
                $target['display_name'],
                $actor,
            );
            break;
        case 'reset':
            ensure($admin, $deny);
            ensure(($in['confirm'] ?? '') === 'RESET', 'Type RESET to confirm.');
            resetDay($sim);
            break;
        default:
            throw new DomainException('Unknown operation.');
    }
    $sim['revision']++;
    return $result;
}
function snapshot(array $sim, array $user): array
{
    $now = intdiv($sim['sim_second'], 60);
    $rows = allFlights();
    foreach ($rows as &$f) {
        $f['status'] = phase($f, $now);
        $f['mutable'] = movable($f, $now);
        $f['window'] = gateTimes($f);
        $f['capacity'] = CAPACITY[$f['aircraft']];
    }
    unset($f);
    $ground = in_array($user['role'], ['Admin', 'Ground crew'], true);
    $pax = $ground
        ? query(
            'SELECT p.*,b.id AS bag_id, b.tag,b.kg,b.stage FROM passengers p LEFT JOIN bags b ON b.passenger_id=p.id ORDER BY p.id DESC',
        )->fetchAll()
        : [];
    $team =
        $user['role'] === 'Admin'
            ? query('SELECT id,display_name,email,role,enabled FROM operators ORDER BY id')->fetchAll()
            : [];
    $feed = query('SELECT * FROM activity ORDER BY id DESC LIMIT 500')->fetchAll();
    return [
        'user' => $user,
        'sim' => $sim,
        'flights' => $rows,
        'feed' => $feed,
        'people' => $pax,
        'team' => $team,
        'gates' => GATES,
        'runways' => RUNWAYS,
        'capacity' => CAPACITY,
        'weather' => WEATHER,
        'roles' => ROLES,
    ];
}
