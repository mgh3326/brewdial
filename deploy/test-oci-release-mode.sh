#!/usr/bin/env bash
set -euo pipefail

workflow="$(cd "$(dirname "$0")/.." && pwd)/.github/workflows/deploy-oci.yml"
fixture="$(mktemp -d)"
trap 'rm -rf "$fixture"' EXIT

# Execute the workflow's actual shell steps against a local Git remote.
extract_step() {
  awk -v name="$1" '
    $0 == "      - name: " name { found = 1; next }
    found && /^      - name:/ { exit }
    found && /^        run: \|$/ { script = 1; next }
    script && /^          / { print substr($0, 11); next }
    script && NF { exit }
  ' "$workflow"
}

extract_step "Decide automatic release mode" > "$fixture/mode"
extract_step "Decide mode" > "$fixture/build-mode"
extract_step "Fast-forward production for automatic release" > "$fixture/advance"
extract_step "Refuse a stale release" > "$fixture/freshness"
extract_step "Point production at the pushed digest (exact manifest bytes)" > "$fixture/publish"

# Evaluate the actual build, release, and manifest step conditions over the
# subset of the Actions expression grammar used by these gates.
publication_gate() {
  node - "$workflow" "$1" "$2" <<'JS'
const [workflow, mode, freshness] = process.argv.slice(2)
const source = require('node:fs').readFileSync(workflow, 'utf8')
const evaluate = (expression, needs, steps) => {
  if (!/^[\w .!&|'=()\n-]+$/.test(expression)) throw new Error('Unexpected gate syntax')
  const code = expression.trim().replaceAll('needs.auto-mode', 'needs["auto-mode"]')
  const github = { event_name: 'workflow_run' }
  return Function('needs', 'steps', 'github', 'cancelled', `return (${code})`)(
    needs, steps, github, () => false,
  )
}
const needs = { 'auto-mode': { result: 'success', outputs: { mode } } }
const condition = (job) => source.match(new RegExp(`^  ${job}:\n[\\s\\S]*?^    if: >-\n((?:^      [^\n]+\n)+)`, 'm'))[1]
const build = evaluate(condition('build'), needs)
needs.build = { result: build ? 'success' : 'skipped', outputs: { mode: build ? 'deploy' : '' } }
needs.plan = { result: needs.build.result }
const release = evaluate(condition('release'), needs)
const writer = source.match(/^      - name: Point production at the pushed digest[^\n]*\n        if: ([^\n]+)/m)[1]
console.log([build, release, release && evaluate(writer, needs, { fresh: { outputs: { skip: freshness } } })].join(' '))
JS
}

# Interpret the gate's conjunction of equality tests over fixture payload fields.
eligible() {
  awk -F "'" -v conclusion="$1" -v branch="$2" -v event="$3" '
    BEGIN {
      input["github.event_name"] = "workflow_run"
      input["github.event.workflow_run.conclusion"] = conclusion
      input["github.event.workflow_run.event"] = event
      input["github.event.workflow_run.head_branch"] = branch
    }
    /^  auto-mode:$/ { job = 1 }
    job && /^    if: >-$/ { gate = 1; next }
    gate && /^      github\./ {
      field = $1
      sub(/^ +/, "", field)
      sub(/ == $/, "", field)
      if (!(field in input) || input[field] != $2) mismatch = 1
      count++
      next
    }
    gate { exit }
    END { exit !(count == 4 && !mismatch) }
  ' "$workflow"
}

git init -q --bare "$fixture/origin"
git init -q -b main "$fixture/work"
cd "$fixture/work"
git config user.name Fixture
git config user.email fixture
git remote add origin "$fixture/origin"

commit() {
  git add --all
  git commit -qm "$1"
}

git commit -qm root --allow-empty
older="$(git rev-parse HEAD)"
mkdir -p packages/db/migrations-mysql
echo baseline > packages/db/migrations-mysql/base.sql
commit live
live="$(git rev-parse HEAD)"
git branch production
echo clean > clean.txt
commit clean
clean="$(git rev-parse HEAD)"
echo next >> clean.txt
commit next
next="$(git rev-parse HEAD)"
echo migration > packages/db/migrations-mysql/new.sql
commit migration
migration="$(git rev-parse HEAD)"
echo later >> clean.txt
commit later
later="$(git rev-parse HEAD)"
git checkout -q -b runner "$clean"
mkdir -p packages/db/scripts
echo runner > packages/db/scripts/migrate-mysql.ts
commit runner
runner="$(git rev-parse HEAD)"
git checkout -q -b vendor "$clean"
mkdir -p packages/db/src
echo vendor > packages/db/src/vendor.ts
commit vendor
vendor="$(git rev-parse HEAD)"
git checkout -q main
git merge -q --no-ff runner -m 'Keep runner-only candidate on main history'
git merge -q --no-ff vendor -m 'Keep vendor-only candidate on main history'
main_tip="$(git rev-parse HEAD)"
git push -q origin main production

# Stub the status API. All refs and pushes in this test are local.
mkdir "$fixture/bin"
cat > "$fixture/bin/gh" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
if [ "$2" = --paginate ]; then
  [ "$3" = "repos/${GITHUB_REPOSITORY}/commits/${CANDIDATE}/statuses" ]
  printf 'success\t%s\n' "${STATUS_URL}"
else
  printf '%s\n' "$@" > "$STATUS_POST"
fi
STUB
chmod +x "$fixture/bin/gh"
export PATH="$fixture/bin:$PATH"
export GITHUB_SERVER_URL=/fixture-server GITHUB_REPOSITORY=fixture/repo DEPLOY_RUN_ID=12
export GITHUB_OUTPUT="$fixture/output" GITHUB_STEP_SUMMARY="$fixture/summary" STATUS_POST="$fixture/status"
export STATUS_URL="${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${DEPLOY_RUN_ID}"
MIGRATION_PATHS="$(awk '/^  MIGRATION_PATHS: / { paths = 1; next } paths && /^    / { print substr($0, 5); next } paths { exit }' "$workflow")"
export MIGRATION_PATHS

check_mode() {
  local label="$1" expected="$2" sha="$3" conclusion="$4" branch="$5" event="${6:-workflow_run}" actual
  git checkout -q --detach "$sha"
  : > "$GITHUB_OUTPUT"
  : > "$GITHUB_STEP_SUMMARY"
  rm -f "$STATUS_POST"
  if eligible "$conclusion" "$branch" "$event"; then
    CANDIDATE="$sha" bash "$fixture/mode" 2>"$fixture/git.log" || { cat "$fixture/git.log"; return 1; }
    actual="$(sed -n 's/^mode=//p' "$GITHUB_OUTPUT")"
  else
    actual=skip
  fi
  [ "$actual" = "$expected" ] || { echo "$label: expected $expected, got $actual"; return 1; }
  printf '%s → %s\n' "$label" "$actual"
  if [ "$actual" = held ]; then
    diff -u <(printf '%s\n' api -X POST "repos/${GITHUB_REPOSITORY}/statuses/${sha}" \
      -f context=auto-release -f state=pending -f 'description=held: migration — release by hand') "$STATUS_POST"
    grep -Fq "git push origin ${sha}:production" "$GITHUB_STEP_SUMMARY"
    [ "$(git --git-dir="$fixture/origin" rev-parse refs/heads/production)" = "$live" ]
    [ "$(publication_gate "$actual" false)" = 'false false false' ]
    echo "  exit 0, pending status, backup command present, branch unchanged, production writer gated"
  else
    [ ! -e "$STATUS_POST" ]
    if [ "$actual" = release ]; then
      [ "$(publication_gate "$actual" false)" = 'true true true' ]
    else
      [ "$(publication_gate "$actual" false)" = 'false false false' ]
    fi
  fi
}

check_mode 'success + main + workflow_run + clean' release "$clean" success main
check_mode 'second clean candidate checked before first releases' release "$next" success main
check_mode 'failed Deploy stage' skip "$clean" failure main
check_mode 'non-main Deploy stage' skip "$clean" success feature
check_mode 'migration since production' held "$migration" success main
check_mode 'candidate behind production' skip "$older" success main
check_mode 'clean commit after held migration' held "$later" success main
check_mode 'manual Deploy stage' skip "$clean" success main workflow_dispatch
STATUS_URL="${STATUS_URL%/*}/13" check_mode 'deploy-ok from another run' skip "$clean" success main
check_mode 'MySQL runner-only change' held "$runner" success main
check_mode 'migration vendor dependency only' held "$vendor" success main

: > "$GITHUB_OUTPUT"
EVENT_NAME=pull_request DRY_RUN_INPUT= bash "$fixture/build-mode"
grep -Fxq mode=dry-run "$GITHUB_OUTPUT"
: > "$GITHUB_OUTPUT"
git checkout -q --detach "$live"
EVENT_NAME=push DRY_RUN_INPUT= bash "$fixture/build-mode" 2>"$fixture/git.log"
grep -Fxq mode=deploy "$GITHUB_OUTPUT"
bash "$fixture/freshness" 2>>"$fixture/git.log"
grep -Fxq skip=false "$GITHUB_OUTPUT"
echo 'production push → deploy, current tip accepted'

: > "$GITHUB_OUTPUT"
git checkout -q --detach "$clean"
CHECKED_TIP="$live" bash "$fixture/advance" 2>"$fixture/git.log"
bash "$fixture/freshness" 2>>"$fixture/git.log"
grep -Fxq skip=false "$GITHUB_OUTPUT"
[ "$(git --git-dir="$fixture/origin" rev-parse refs/heads/production)" = "$clean" ]
echo 'checked production tip → fast-forward, stale check accepts candidate'

# A failed tag move can leave the branch already advanced on a release retry.
: > "$GITHUB_OUTPUT"
CHECKED_TIP="$live" bash "$fixture/advance" 2>"$fixture/git.log"
bash "$fixture/freshness" 2>>"$fixture/git.log"
[ "$(cat "$GITHUB_OUTPUT")" = skip=false ]
echo 'retry after branch advance → stale check accepts the same candidate'

# Simulate a main rewrite after the mode checks and before the release job.
: > "$GITHUB_OUTPUT"
git checkout -q --detach "$next"
git --git-dir="$fixture/origin" update-ref refs/heads/main "$clean"
CHECKED_TIP="$clean" bash "$fixture/advance" 2>"$fixture/git.log"
grep -Fxq skip=true "$GITHUB_OUTPUT"
[ "$(git --git-dir="$fixture/origin" rev-parse refs/heads/production)" = "$clean" ]
echo 'candidate removed from main after admission → skip'
git --git-dir="$fixture/origin" update-ref refs/heads/main "$main_tip"

# Let the real fixture push succeed, then simulate loss of its acknowledgment.
export REAL_GIT="$(command -v git)"
cat > "$fixture/bin/git" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
"$REAL_GIT" "$@"
if [[ "$*" == *'push origin HEAD:refs/heads/production' ]]; then
  exit 1
fi
STUB
chmod +x "$fixture/bin/git"
: > "$GITHUB_OUTPUT"
CHECKED_TIP="$clean" bash "$fixture/advance" 2>"$fixture/git.log"
bash "$fixture/freshness" 2>>"$fixture/git.log"
[ "$(cat "$GITHUB_OUTPUT")" = skip=false ]
[ "$(git --git-dir="$fixture/origin" rev-parse refs/heads/production)" = "$next" ]
echo 'push acknowledgment lost after ref update → stale check accepts the candidate'
rm "$fixture/bin/git"
git --git-dir="$fixture/origin" update-ref refs/heads/production "$clean"

: > "$GITHUB_OUTPUT"
git checkout -q --detach "$next"
# The old implementation used the first observed tip for both candidates.
CHECKED_TIP="$live" bash "$fixture/advance" 2>"$fixture/git.log"
if [ "$(git --git-dir="$fixture/origin" rev-parse refs/heads/production)" != "$next" ]; then
  echo 'second clean candidate failed to advance after first release'
  exit 1
fi
echo 'second clean candidate → fast-forward from first candidate'

# A slow older build is serviced after the newer candidate and cannot rewind it.
: > "$GITHUB_OUTPUT"
git checkout -q --detach "$clean"
bash "$fixture/advance" 2>"$fixture/git.log"
grep -Fxq skip=true "$GITHUB_OUTPUT"
[ "$(git --git-dir="$fixture/origin" rev-parse refs/heads/production)" = "$next" ]
echo 'older build finished after newer candidate → skip without rewinding production'

# Exercise the exact-manifest step with a local registry stub.
export DIGEST="sha256:$(printf 'fixture manifest' | sha256sum | cut -d' ' -f1)"
export LIVE_DIGEST="sha256:$(printf 'previous fixture manifest' | sha256sum | cut -d' ' -f1)"
export PUT_LOG="$fixture/production-put" EVENT_NAME=workflow_run IMAGE=registry/fixture GITHUB_ACTOR=fixture GH_TOKEN=fixture
cat > "$fixture/bin/curl" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
case "$*" in
  *'/token?'*) echo '{"token":"fixture"}' ;;
  *'-X PUT'*) touch "$PUT_LOG" ;;
  *'-I'*) if [ -e "$PUT_LOG" ]; then
            printf 'docker-content-digest: %s\n' "$DIGEST"
          else
            printf 'docker-content-digest: %s\n' "$LIVE_DIGEST"
          fi ;;
  *) printf 'fixture manifest' > manifest.bin
     printf 'content-type: application/vnd.oci.image.manifest.v1+json\n' > headers.txt
     if [ -n "${REWRITE_MAIN_TO:-}" ]; then
       git --git-dir="${FIXTURE_REMOTE}" update-ref refs/heads/main "$REWRITE_MAIN_TO"
     fi ;;
esac
STUB
chmod +x "$fixture/bin/curl"
git checkout -q --detach "$next"
[ "$(publication_gate release false)" = 'true true true' ]
: > "$GITHUB_STEP_SUMMARY"
if REWRITE_MAIN_TO="$clean" FIXTURE_REMOTE="$fixture/origin" bash "$fixture/publish" 2>"$fixture/git.log"; then
  echo 'expected the tag step to fail after main diverged from production'
  exit 1
fi
[ ! -e "$PUT_LOG" ]
grep -Fxq -- "- production SHA: $next" "$GITHUB_STEP_SUMMARY"
grep -Fxq -- "- main SHA: $clean" "$GITHUB_STEP_SUMMARY"
grep -Fxq -- "- live tag digest: $LIVE_DIGEST" "$GITHUB_STEP_SUMMARY"
git --git-dir="$fixture/origin" update-ref refs/heads/main "$main_tip"
bash "$fixture/publish" 2>"$fixture/git.log"
[ -e "$PUT_LOG" ]
echo 'main rewritten during manifest fetch after branch advance → failure with both SHAs and live digest, no PUT'
echo 'production tag PUT → allowed after main is restored'

: > "$GITHUB_OUTPUT"
git checkout -q --detach "$migration"
CHECKED_TIP="$live" bash "$fixture/advance" 2>"$fixture/git.log"
grep -Fxq skip=true "$GITHUB_OUTPUT"
grep -Fxq "repos/${GITHUB_REPOSITORY}/statuses/${migration}" "$STATUS_POST"
grep -Fxq 'state=pending' "$STATUS_POST"
[ "$(git --git-dir="$fixture/origin" rev-parse refs/heads/production)" = "$next" ]
echo 'release-time migration diff → held against current tip'

: > "$GITHUB_OUTPUT"
git checkout -q --detach "$live"
bash "$fixture/freshness" 2>"$fixture/git.log"
grep -Fxq skip=true "$GITHUB_OUTPUT"
echo 'old production tip → stale check skips'

# Pin the workflow-level routing which prevents ineligible and held completions
# from evicting a pending manual workflow before the mode job can run.
grep -Fq "github.event_name == 'workflow_run' && format('deploy-oci-candidate-{0}', github.run_id) ||" "$workflow"
echo 'Deploy stage completions → isolated workflow group before release admission'

# Production writers must be inside a job that admits only release-mode
# workflow_run candidates. Count both writers so a missing match fails closed.
awk '
  /^  [a-z][a-z-]*:$/ { gated = 0 }
  /github.event_name != .workflow_run. \|\| needs.auto-mode.outputs.mode == .release./ { gated = 1 }
  /push origin HEAD:refs\/heads\/production|--data-binary .*\/manifests\/production/ {
    writers++
    if (!gated) unguarded = 1
  }
  END { exit (writers != 2 || unguarded) }
' "$workflow"
echo 'production branch and GHCR tag writers → automatic release mode only'

awk '
  /group: oci-release-production-tag$/ { group = 1; next }
  group && /^    permissions:/ { exit }
  group && /queue: max$/ { retained = 1 }
  END { exit !retained }
' "$workflow"
echo 'shared release group → retain pending candidates when builds finish out of order'
