#!/usr/bin/env bash
(
  set -eu
  cd "$(dirname "${BASH_SOURCE[0]}")"
  if [[ ! -f .env.deploy ]]; then
    echo 'Copy .env.deploy.example to .env.deploy and fill in your server settings.' >&2
    exit 1
  fi
  source ./.env.deploy
  if [[ ! $DEPLOY_HOST =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]*$ ||
        ! $DEPLOY_USER =~ ^[a-zA-Z_][a-zA-Z0-9_-]*$ ||
        ! $DEPLOY_SCRIPT =~ ^/[a-zA-Z0-9_./-]+$ ||
        ! $DEPLOY_DIR =~ ^/[a-zA-Z0-9_./-]+$ ||
        ! -f $DEPLOY_KEY || ! -r $DEPLOY_KEY ]]; then
    echo 'Check the host, user, absolute remote paths and readable SSH key in .env.deploy.' >&2
    exit 1
  fi
  git fetch origin refs/heads/ai/whatsapp-reply-style
  revision=$(git rev-parse --verify 'FETCH_HEAD^{commit}')
  git log -1 --oneline "$revision"

  printf 'Type DEPLOY to continue: '
  read -r answer
  [ "$answer" = DEPLOY ] || exit 0

  server="$DEPLOY_USER@$DEPLOY_HOST"
  ssh_options=(-i "$DEPLOY_KEY"
    -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes)

  ssh "${ssh_options[@]}" "$server" "sudo /bin/bash -n $DEPLOY_SCRIPT"

  archive_dir=$(mktemp -d "${TMPDIR:-/tmp}/wacrm.XXXXXXXX")
  archive_name="wacrm-$revision.tar.gz"
  remote_archive="${DEPLOY_DIR%/}/$archive_name"
  git archive --format=tar.gz --output="$archive_dir/$archive_name" "$revision"
  scp "${ssh_options[@]}" "$archive_dir/$archive_name" "$server:$remote_archive"
  ssh "${ssh_options[@]}" "$server" \
    "sudo /bin/bash $DEPLOY_SCRIPT $DEPLOY_HOST unused $revision $remote_archive"

  printf 'Deployed %s successfully.\n' "$revision"
)
