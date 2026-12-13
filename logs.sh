#!/usr/bin/env bash
set -eu

usage() {
  echo 'bash logs.sh [app|errors|db|auth|storage|realtime|https]'
  echo 'Follow the last 100 lines and new messages. Press Ctrl+C to stop.'
  echo 'The errors mode searches the last 1000 app lines once.'
}

if (( $# > 1 )); then usage >&2; exit 2; fi
case ${1:-app} in
  app|errors) container=supabase-wacrm-1 ;;
  db) container=supabase-db ;;
  auth) container=supabase-auth ;;
  storage) container=supabase-storage ;;
  realtime) container=realtime-dev.supabase-realtime ;;
  https) container=wacrm-https ;;
  -h|--help) usage; exit 0 ;;
  *) usage >&2; exit 2 ;;
esac

cd "$(dirname "${BASH_SOURCE[0]}")"
if [[ ! -f .env.deploy ]]; then
  echo 'Copy .env.deploy.example to .env.deploy and configure SSH first.' >&2
  exit 1
fi
source ./.env.deploy
if [[ ! $DEPLOY_HOST =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]*$ ||
      ! $DEPLOY_USER =~ ^[a-zA-Z_][a-zA-Z0-9_-]*$ ||
      ! -f $DEPLOY_KEY || ! -r $DEPLOY_KEY ]]; then
  echo 'Check the host, user and SSH key in .env.deploy.' >&2
  exit 1
fi

remote=(ssh -i "$DEPLOY_KEY" -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes
        "$DEPLOY_USER@$DEPLOY_HOST")
if [[ ${1:-app} == errors ]]; then
  set -o pipefail
  "${remote[@]}" "sudo -n docker logs --timestamps --tail 1000 $container 2>&1" |
    awk 'tolower($0) ~ /error|failed|exception|fatal|panic/ { print }' || {
      echo 'Could not read application logs. Check SSH, sudo and container status.' >&2
      exit 1
    }
else
  exec "${remote[@]}" "sudo -n docker logs --timestamps --tail 100 --follow $container"
fi
