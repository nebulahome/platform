#!/usr/bin/env bash
# What happens to the lines when something breaks, in throw-away containers without a network:
#
#   docker build -t nebulahome/platform:logging-test .          # from the repository's root
#   apps/logger/test/container/run.sh nebulahome/platform:logging-test [scenario...]
#
# A service numbers its lines, so one missing or said twice is counted. Not in CI, where no workflow
# builds the image. Nothing outside the containers is touched; they are removed at the end.
set -u
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")" || exit 1
FULL="${1:?the image to test}"; shift
IMAGE=nebula-logger-test
WORK="$(mktemp -d)"
trap 'docker ps -aq --filter label=nebula-logger-test | xargs -r docker rm -fv >/dev/null 2>&1; rm -rf "$WORK"' EXIT

expect() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: got $2, expected $3"; fi; }
over() { if [ "$2" -gt "$3" ]; then echo "ok   $1 ($2)"; else echo "FAIL $1: got $2, expected more than $3"; fi; }
inside() { local n=$1; shift; docker exec "logger-test-$n" sh -c "$*"; }
output() { docker logs "logger-test-$1" 2>&1; }
sql() { inside "$1" "PGPASSWORD=\$(cat /data/secrets/postgres-password) psql -U nebula -d nebula -h 127.0.0.1 -p 5433 -Atc \"$2\""; }
start() { local n=$1; shift; docker run -d --name "logger-test-$n" --label nebula-logger-test --network none "$@" "$IMAGE" >/dev/null; }
ready() {
  for _ in $(seq 90); do
    [ "$(sql "$1" "SELECT count(*) > 0 FROM history.logs WHERE source_id = 'producer'" 2>/dev/null)" = t ] && return
    sleep 1
  done
  echo "FAIL $1 did not start"; output "$1" | tail -5; return 1
}
pid() { inside "$1" "s6-svstat -o pid /run/service/logger"; }
last() { docker cp "logger-test-$1:/tmp/producer-seq" - 2>/dev/null | tar xO; }
quiet() { inside "$1" 's6-svc -d /run/service/producer'; sleep 5; }

# Every line there, and none twice, in both places. The page counts a few lines written while the
# number was saved: `seq` is written after them.
tally() {
  local n=$1 max; max=$(last "$n")
  expect "docker logs has each of $max lines once" "$(output "$n" | grep -oE '"seq":[0-9]+' | cut -d: -f2 | sort -n | uniq -c |
    awk -v max="$max" '{seen++; twice += $1 - 1} END {print (max - seen) " missing, " twice + 0 " twice"}')" "0 missing, 0 twice"
  [ "${2:-}" = output ] || expect "the database has each of $max lines once" \
    "$(sql "$n" "SELECT $max - count(DISTINCT context->>'seq') || ' missing, ' || count(*) - count(DISTINCT context->>'seq') || ' twice' FROM history.logs WHERE source_id = 'producer'")" "0 missing, 0 twice"
}

frozen() { start frozen -e RATE=200; ready frozen || return
  local p before; p=$(pid frozen); inside frozen "kill -STOP $p"; before=$(last frozen); sleep 12
  over "a service goes on writing while logger is frozen" "$(($(last frozen) - before))" 2000
  inside frozen "kill -CONT $p"; sleep 2; quiet frozen; tally frozen; }

killed() { start killed -e RATE=1000 -e LOG_FILES=20; ready killed || return
  for _ in $(seq 10); do inside killed "kill -9 \$(s6-svstat -o pid /run/service/logger)"; sleep 2; done
  quiet killed; tally killed
  expect "docker logs says each time that logger died" "$(output killed | grep -c '^logger exited with 256')" 10; }

nodb() { start nodb -e RATE=100; ready nodb || return
  inside nodb 's6-svc -d /run/service/postgres'; sleep 3; local before; before=$(output nodb | grep -c '"seq"'); sleep 10
  over "docker logs goes on without the database" "$(($(output nodb | grep -c '"seq"') - before))" 500
  inside nodb 's6-svc -u /run/service/postgres'; sleep 8; quiet nodb; tally nodb
  # Left out: what ready() itself asked while the migrations were half done, which Postgres refused.
  expect "a short absence is no problem on the page" "$(sql nodb "SELECT count(*) FROM history.logs WHERE level >= 40 AND source_id IN ('logger', 'postgres') AND coalesce(context->>'detail', '') NOT LIKE '%FROM history.logs WHERE source_id%'")" 0; }

halt() { start halt -e RATE=500; ready halt || return
  inside halt 'touch /run/halt-now; s6-svc -u /run/service/crasher'
  expect "the container ends with the service's code" "$(timeout 40 docker wait logger-test-halt)" 1
  tally halt output
  over "docker logs has the service's last words" "$(output halt | grep -c 'Error: BOOT-CRASH')" 0; }

collector() { start collector -e RATE=1000 -e LOG_FILES=20; ready collector || return
  for _ in $(seq 5); do inside collector 'pkill -9 -f "s6-log.*/data/logs/producer"'; sleep 2; done
  quiet collector; tally collector; }

rotation() { start rotation -e RATE=1000 -e LOG_BYTES=100000 -e LOG_FILES=200; ready rotation || return
  sleep 8; over "the files rotate" "$(inside rotation 'ls /data/logs/producer | wc -l')" 10; quiet rotation; tally rotation; }

overrun() { start overrun -e RATE=1000 -e LOG_BYTES=100000 -e LOG_FILES=2; ready overrun || return
  local p; p=$(pid overrun); inside overrun "kill -STOP $p"; sleep 8; inside overrun "kill -CONT $p"; sleep 3; quiet overrun
  over "lines lost for want of room are said to be, in docker logs" "$(output overrun | grep -c 'Lines were lost')" 0
  over "and on the page" "$(sql overrun "SELECT count(*) FROM history.logs WHERE source_id = 'logger' AND message LIKE 'Lines were lost%'")" 0
  expect "and none is said twice" "$(sql overrun "SELECT count(*) - count(DISTINCT context->>'seq') FROM history.logs WHERE source_id = 'producer'")" 0; }

power() { start power -e RATE=500; ready power || return
  docker kill logger-test-power >/dev/null; docker start logger-test-power >/dev/null; sleep 5; ready power; sleep 3; quiet power; tally power; }

broken() { start broken -e RATE=100 -e LOG_LEVEL=nonsense; sleep 25
  over "services run while logger cannot start" "$(last broken)" 500
  over "their lines are in the files" "$(inside broken 'cat /data/logs/producer/*' | grep -c tick)" 500
  over "docker logs says why" "$(output broken | grep -c LOG_LEVEL)" 0; }

secrets() { start secrets -e RATE=10; ready secrets || return; sleep 3
  expect "no secret in docker logs" "$(output secrets | grep -oE 'PLAIN-[a-z]+' | sort -u | tr '\n' ' ')" ""
  expect "no secret in the database" "$(sql secrets "SELECT coalesce(string_agg(DISTINCT substring(message || context::text from 'PLAIN-[a-z]+'), ' '), '') FROM history.logs WHERE source_id = 'samples'")" ""
  expect "all of its lines are there" "$(sql secrets "SELECT count(*) FROM history.logs WHERE source_id = 'samples'")" 11
  expect "a lock has no name in docker logs" "$(output secrets | grep -oE 'lock\.[a-z_[]+hidden|lock\.front_door' | sort -u)" "lock.[hidden"
  expect "and has it on the page" "$(sql secrets "SELECT context->>'entityId' FROM history.logs WHERE message = 'Lock did not answer'")" lock.front_door
  expect "an integration cannot read the files" "$(inside secrets 's6-setuidgid nebula cat /data/logs/samples/current 2>&1 | grep -c PLAIN')" 0; }

# A house that is not on UTC: every line keeps its own time.
rome() { start rome -e RATE=10 -e TZ=Europe/Rome; ready rome || return; sleep 3
  expect "no line is an hour out" "$(sql rome "SELECT count(*) FROM history.logs WHERE abs(extract(epoch FROM now() - time)) > 900")" 0
  over "with text lines among them" "$(sql rome "SELECT count(*) FROM history.logs WHERE source_id = 'postgres'")" 5; }

# The disk the files are on fills up, then is freed. Postgres must keep answering.
disk() { start disk -e RATE=100 --tmpfs /data/logs:size=6m; ready disk || return
  inside disk 'dd if=/dev/zero of=/data/logs/producer/filler bs=1k count=20000 2>/dev/null'
  expect "Postgres answers with the disk full" "$(inside disk 'export PGPASSWORD=$(cat /data/secrets/postgres-password); i=0; while [ $i -lt 300 ]; do i=$((i+1)); timeout 5 psql -U nebula -d nebula -h 127.0.0.1 -p 5433 -Atc "SELEC $i" 2>&1 | grep -q "syntax error" || break; done; echo $i')" 300
  inside disk 'rm /data/logs/producer/filler'; sleep 6; quiet disk; tally disk
  expect "and its errors are on the page" "$(sql disk "SELECT count(*) FROM history.logs WHERE source_id = 'postgres' AND level = 50 AND message LIKE '%\\\"SELEC\\\"%'")" 300; }

# The platform as it is: every service has its file, and a healthy house starts without problems.
platform() { IMAGE=$FULL start platform
  for _ in $(seq 90); do inside platform 'curl -fsk -o /dev/null https://127.0.0.1:8443/api/v1/setup || curl -fs -o /dev/null http://127.0.0.1:3000/api/v1/health' 2>/dev/null && break; sleep 1; done; sleep 12
  echo "     folders: $(inside platform 'ls /data/logs' | tr '\n' ' ')"
  echo "     lines: $(sql platform "SELECT string_agg(source_id || ' ' || n, ', ') FROM (SELECT source_id, count(*) n FROM history.logs GROUP BY 1 ORDER BY 1) s")"
  echo "     problems:"; sql platform "SELECT DISTINCT level, source_id, left(message, 140) FROM history.logs WHERE level >= 40"
  docker stop -t 60 logger-test-platform >/dev/null
  expect "logger stops last" "$(output platform | grep '\]\[logger\]' | tail -1 | grep -c 'Shutting down')" 1
  docker start logger-test-platform >/dev/null; sleep 30
  echo "     problems after a restart:"; sql platform "SELECT DISTINCT level, source_id, left(message, 140) FROM history.logs WHERE level >= 40 AND time > now() - interval '45 seconds'"; }

docker build -q --build-arg "IMAGE=$FULL" -t "$IMAGE" . >/dev/null || exit 1
[ $# -gt 0 ] || set -- frozen killed nodb halt collector rotation overrun power broken secrets rome disk platform
for name in "$@"; do "$name" > "$WORK/$name" 2>&1 & sleep 0.3; done
wait
for name in "$@"; do echo "# $name"; cat "$WORK/$name"; done
! grep -q '^FAIL' "$WORK"/*
