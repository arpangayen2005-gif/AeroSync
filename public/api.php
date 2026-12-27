<?php
declare(strict_types=1);
require __DIR__ . '/../app/airport.php';
require __DIR__ . '/../app/actions.php';
date_default_timezone_set('Asia/Kolkata');
ini_set('display_errors', '0');
header('Content-Type: application/json; charset=UTF-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
session_name('aerosync_sid');
session_set_cookie_params([
    'path' => dirname($_SERVER['SCRIPT_NAME']) ?: '/',
    'httponly' => true,
    'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
    'samesite' => 'Strict',
]);
if (!session_start()) {
    http_response_code(500);
    echo json_encode([
        'error' =>
            'PHP cannot start a session. Set session.save_path in php.ini to a writable directory and restart the server.',
    ]);
    exit();
}
$_SESSION['token'] ??= bin2hex(random_bytes(24));
function reply(array $body, int $status = 200): never
{
    http_response_code($status);
    echo json_encode(
        $body + ['token' => $_SESSION['token'] ?? ''],
        JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE,
    );
    exit();
}
$config = require is_file(__DIR__ . '/../app/local.php')
    ? __DIR__ . '/../app/local.php'
    : __DIR__ . '/../app/config.php';
try {
    $in = json_decode(file_get_contents('php://input'), true) ?: [];
    $action = $in['action'] ?? 'state';
    if ($action !== 'state') {
        ensure(
            $_SERVER['REQUEST_METHOD'] === 'POST' &&
                hash_equals($_SESSION['token'], $_SERVER['HTTP_X_CSRF'] ?? ''),
            'Session expired. Refresh the page.',
        );
    }
    if ($action === 'logout') {
        $_SESSION = [];
        session_regenerate_id(true);
        $_SESSION['token'] = bin2hex(random_bytes(24));
        reply(['logout' => true]);
    }
    $pdo = db();
    install();
    $pdo->beginTransaction();
    // Serialize all clock changes and slot reservations across operators.
    $sim = query('SELECT * FROM simulation WHERE id=1 FOR UPDATE')->fetch();
    $empty = !query('SELECT id FROM operators LIMIT 1')->fetch();
    $uid = $_SESSION['uid'] ?? null;
    if ($action === 'setup') {
        ensure($empty, 'An administrator already exists. Sign in.');
        $uid = createUser('Admin');
        resetDay($sim);
        $sim['revision']++;
    } elseif ($action === 'login') {
        $row = query('SELECT * FROM operators WHERE email=?', [emailInput()])->fetch();
        ensure(
            $row && $row['enabled'] && password_verify($in['password'] ?? '', $row['pass_hash']),
            'Check your email, password and account access.',
        );
        $uid = $row['id'];
    }
    $user = $uid
        ? query('SELECT id,display_name,email,role FROM operators WHERE id=? AND enabled=1', [$uid])->fetch()
        : false;
    if (!$user) {
        unset($_SESSION['uid']);
        $pdo->rollBack();
        reply(['auth' => $empty ? 'setup' : 'login']);
    }
    if ($action !== 'setup') {
        advance($sim);
    }
    $result = [];
    if (!in_array($action, ['state', 'setup', 'login'], true)) {
        ensure(
            ($in['revision'] ?? -1) === $sim['revision'],
            'Another operator changed the schedule. Review the update and try again.',
        );
        $result = action($action, $sim, $user);
    }
    saveClock($sim);
    $same =
        $_SERVER['REQUEST_METHOD'] === 'POST' &&
        $action === 'state' &&
        ($in['version'] ?? '') === $sim['revision'] . '-' . intdiv($sim['sim_second'], 60);
    $response = $same ? ['sim' => $sim] : snapshot($sim, $user);
    if ($_SERVER['REQUEST_METHOD'] === 'GET' && isset($_GET['resource'])) {
        $key = $_GET['resource'];
        ensure(in_array($key, ['flights', 'gates', 'runways', 'feed', 'sim'], true), 'Unknown resource.');
        $resource = $response[$key];
        if ($key === 'flights' && isset($_GET['id'])) {
            $resource = array_values(array_filter($resource, fn($row) => $row['id'] === (int) $_GET['id']))[0] ?? null;
            ensure($resource !== null, 'Unknown flight.');
        }
        $pdo->commit();
        reply(['revision' => $sim['revision'], 'data' => $resource]);
    }
    $pdo->commit();
    if (in_array($action, ['setup', 'login'], true)) {
        session_regenerate_id(true);
        $_SESSION['uid'] = $uid;
        $_SESSION['token'] = bin2hex(random_bytes(24));
    }
    reply($response + $result + ['socket' => $config['socket_url']]);
} catch (Throwable $e) {
    if (isset($pdo) && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    if ($e instanceof DomainException) {
        reply(['error' => $e->getMessage()], 422);
    }
    error_log('AeroSync: ' . $e->getMessage());
    $message =
        $e->getMessage() === 'mysql driver'
            ? 'Enable pdo_mysql in your PHP settings and restart the server.'
            : 'Database unavailable. Start MySQL and check the connection in app/config.php. See the PHP error log for details.';
    reply(['error' => $message], 500);
}
