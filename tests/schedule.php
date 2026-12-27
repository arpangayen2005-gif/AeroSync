<?php
// Pure PHP checks. No database or server required.
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require __DIR__ . '/../app/airport.php';
$n = 0;
function verify(bool $value, string $description): void {
    global $n;
    if (!$value) throw new RuntimeException('FAILED: ' . $description);
    echo 'PASS  ' . $description . PHP_EOL;
    $n++;
}
function blocked(callable $work): bool {
    try { $work(); return false; }
    catch (DomainException) { return true; }
}
function movement(string $direction, int $minute): array {
    return ['direction'=>$direction,'eta'=>$minute,'cancelled'=>0,'gate'=>'A1','runway'=>'01L'];
}
$a = movement('Arrival', 600);
$d = movement('Departure', 659);
verify(gateTimes($a)===[607,652], 'Arrival stand window');
verify(gateTimes($d)===[601,651], 'Departure stand window');
verify(blocked(fn()=>assignSlot($d,[$a],'A1')), 'Overlapping reservation is rejected');
verify(assignSlot($d,[$a])['gate']!=='A1', 'Auto selects a free alternative');
verify(assignSlot(movement('Departure',710),[$a],'A1')['gate']==='A1', 'Adjacent reservations can share a gate');
verify(blocked(fn()=>assignSlot(movement('Arrival',604),[$a],'','01L')), 'Four-minute runway separation is rejected');
verify(assignSlot(movement('Arrival',605),[$a],'','01L')['runway']==='01L','Five-minute gap is accepted');
$other=assignSlot($a,[$a]);
verify($other['runway']==='01R','Simultaneous movements use separate runways');
verify(blocked(fn()=>assignSlot($a,[$a,$other])),'Third simultaneous movement is rejected');
verify(assignSlot($a,[$a,$other],'','',true)['eta']===605,'Disruption moves to earliest free runway minute');
verify(phase($a,588)==='Approaching' && !movable($a,588),'Arrival lock boundary');
verify(phase($d,636)==='Boarding' && phase($d,651)==='Taxiing out','Departure milestones');
verify(phase($a,652)==='Completed' && phase($d,659)==='Departed','Final states');
$a['cancelled']=1;
verify(phase($a,600)==='Cancelled' && assignSlot($d,[$a],'A1')['gate']==='A1','Cancellation releases its stand');
verify(blocked(fn()=>assignSlot(movement('Departure',1440),[])),'No scheduling past midnight');
echo "$n schedule checks passed.".PHP_EOL;
