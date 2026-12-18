#!/usr/bin/env bash
# Operator-only account provisioning. Team membership still needs a /join link.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
source ./.env.deploy
[[ $DEPLOY_HOST =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]*$ &&
   $DEPLOY_USER =~ ^[a-zA-Z_][a-zA-Z0-9_-]*$ && -r $DEPLOY_KEY ]] ||
  { echo 'Check SSH settings in .env.deploy.' >&2; exit 1; }

read -r -p 'New user email: ' email
[[ $email =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]] ||
  { echo 'Invalid email address.' >&2; exit 1; }
read -r -p "Create an invitation for $email? Type INVITE to continue: " answer
[[ $answer == INVITE ]] || exit 0

# Send the address as data over stdin, never as a remote shell argument.
{
  printf 'const email = Buffer.from("%s", "base64").toString();\n' "$(printf %s "$email" | base64 | tr -d '\r\n')"
  cat <<'JS'
async function invite() {
  const site = new URL(process.env.NEXT_PUBLIC_SITE_URL);
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key || site.protocol !== "https:") throw new Error();
  const response = await fetch("http://auth:9999/admin/generate_link", {
    method: "POST",
    redirect: "error",
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ type: "invite", email }),
  });
  if (!response.ok) {
    console.error("Auth rejected the invitation (HTTP " + response.status + "). Check whether the user already exists.");
    process.exitCode = 1;
    return;
  }
  const result = await response.json();
  if (result.verification_type !== "invite" || !result.hashed_token) throw new Error();
  const link = new URL("/auth/callback", site);
  link.search = new URLSearchParams({
    type: "invite", token_hash: result.hashed_token, next: "/reset-password",
  }).toString();
  console.error("Send this one-time link only to the verified recipient. No email was sent.");
  console.log(link.href);
}
invite().catch(() => {
  console.error("Could not generate the link. Check Auth connectivity and site configuration.");
  process.exitCode = 1;
});
JS
} | ssh -i "$DEPLOY_KEY" -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes \
  "$DEPLOY_USER@$DEPLOY_HOST" 'sudo -n docker exec -i supabase-wacrm-1 node -'
