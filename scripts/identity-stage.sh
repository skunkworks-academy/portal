#!/usr/bin/env bash
# Run only with the approved identity-staging Azure workload identity.
# No resource creation, credential creation, DNS edits or production fallbacks.
set -euo pipefail
mode="${1:-preflight}"
for name in IDENTITY_STAGE_SUBSCRIPTION IDENTITY_STAGE_TENANT IDENTITY_STAGE_RG IDENTITY_STAGE_FUNCTION IDENTITY_STAGE_STORAGE IDENTITY_STAGE_APP_ID IDENTITY_STAGE_APP_OBJECT_ID IDENTITY_STAGE_ORIGIN IDENTITY_STAGE_PROPERTY IDENTITY_STAGE_TABLE_PREFIX; do
  [[ -n "${!name:-}" ]] || { echo "Missing staging configuration: $name" >&2; exit 1; }
done
[[ "$mode" == preflight || "$mode" == register-callback || "$mode" == deploy ]] || exit 2
[[ "$IDENTITY_STAGE_TENANT" == 338a8916-80d9-467c-a94a-7f61d04ef7d5 ]]
[[ "$(az account show --query id -o tsv)" == "$IDENTITY_STAGE_SUBSCRIPTION" ]]
[[ "$(az account show --query tenantId -o tsv)" == "$IDENTITY_STAGE_TENANT" ]]
[[ "$IDENTITY_STAGE_ORIGIN" =~ ^https://(jobs|portal)-identity-staging[.]skunkworksacademy[.]com$ ]]
[[ "$IDENTITY_STAGE_PROPERTY" == jobs-staging || "$IDENTITY_STAGE_PROPERTY" == portal-staging ]]
[[ "$IDENTITY_STAGE_ORIGIN" == "https://${IDENTITY_STAGE_PROPERTY%-staging}-identity-staging.skunkworksacademy.com" ]]
[[ "$IDENTITY_STAGE_TABLE_PREFIX" =~ ^SwaStage[A-Za-z0-9]{0,20}$ ]]
uuid_pattern="^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$"
[[ "$IDENTITY_STAGE_APP_ID" =~ $uuid_pattern && "$IDENTITY_STAGE_APP_OBJECT_ID" =~ $uuid_pattern ]]
# Explicitly reject existing portal SPA and production names.
[[ "$IDENTITY_STAGE_APP_ID" != e22672ae-61a6-434e-b135-3360557819ec ]]
[[ "$IDENTITY_STAGE_APP_ID" != 21f093b0-e91a-4f62-ad71-2dee1e0cbc20 ]]
[[ "$IDENTITY_STAGE_APP_ID" != 8b1e77b3-3017-4c54-8ab3-0e4864511b55 ]]
[[ "$IDENTITY_STAGE_RG" == *staging* && "$IDENTITY_STAGE_FUNCTION" == *staging* && "$IDENTITY_STAGE_STORAGE" == *stag* ]]
# Require explicit tags, in addition to names and tenant/subscription.
for args in "group" "functionapp" "storage"; do
  case "$args" in
    group) tag=$(az group show -n "$IDENTITY_STAGE_RG" --query 'tags.identityRollout' -o tsv);;
    functionapp) tag=$(az resource show -g "$IDENTITY_STAGE_RG" -n "$IDENTITY_STAGE_FUNCTION" --resource-type Microsoft.Web/sites --query 'tags.identityRollout' -o tsv);;
    storage) tag=$(az storage account show -g "$IDENTITY_STAGE_RG" -n "$IDENTITY_STAGE_STORAGE" --query 'tags.identityRollout' -o tsv);;
  esac
  [[ "$tag" == academy-staging ]] || { echo "Staging isolation tag missing: $args" >&2; exit 1; }
done
# Use ARM metadata reads only; the preflight must not need publishing credentials.
principal=$(az resource show -g "$IDENTITY_STAGE_RG" -n "$IDENTITY_STAGE_FUNCTION" --resource-type Microsoft.Web/sites --query identity.principalId -o tsv)
[[ -n "$principal" ]]
storage_id=$(az storage account show -g "$IDENTITY_STAGE_RG" -n "$IDENTITY_STAGE_STORAGE" --query id -o tsv)
az role assignment list --assignee-object-id "$principal" --fill-principal-name false --scope "$storage_id" --include-inherited --query "[?roleDefinitionName=='Storage Table Data Contributor']" -o json | jq -e 'length>0' >/dev/null
echo "PASS: staging storage role assignment verified by principal object ID."
# Do not grant rights or create an app on the operator's behalf.
echo "Checking dedicated staging sign-in application metadata..."
## Query the exact application object, not a tenant-wide application enumeration.
app_url="https://graph.microsoft.com/v1.0/applications/$IDENTITY_STAGE_APP_OBJECT_ID?\$select=id,appId,signInAudience,tags,web"
app=$(az rest --method GET --url "$app_url" -o json)
echo "$app" | jq -e --arg oid "$IDENTITY_STAGE_APP_OBJECT_ID" --arg client "$IDENTITY_STAGE_APP_ID" '.id==$oid and .appId==$client and .signInAudience=="AzureADMyOrg" and ((.tags // []) | index("academy-identity-staging") != null)' >/dev/null
echo "$app" | jq -e '(.web.redirectUris // []) | all(test("^https://(jobs|portal)-identity-staging[.]skunkworksacademy[.]com/auth/callback$"))' >/dev/null
callback="$IDENTITY_STAGE_ORIGIN/auth/callback"
if ! echo "$app" | jq -e --arg callback "$callback" '(.web.redirectUris // []) | index($callback)!=null' >/dev/null; then
  if [[ "$mode" != register-callback ]]; then echo "Exact confidential staging callback missing." >&2; exit 1; fi
  # Add one exact URL, preserving every already registered web redirect.
  # A dedicated registration is required; no production URI may exist on it.
  echo "$app" | jq -e '(.web.redirectUris // []) | all(test("^https://(jobs|portal)-identity-staging[.]skunkworksacademy[.]com/auth/callback$"))' >/dev/null
  oid=$(echo "$app" | jq -er '.id')
  body=$(echo "$app" | jq -c --arg callback "$callback" '{web:{redirectUris:((.web.redirectUris // [])+[$callback]|unique)}}')
  az rest --method PATCH --url "https://graph.microsoft.com/v1.0/applications/$oid" --body "$body" --output none
  az rest --method GET --url "$app_url" -o json | jq -e --arg c "$callback" '(.web.redirectUris // []) | index($c)!=null' >/dev/null
fi
echo "PASS: isolated staging target, managed identity role and exact confidential callback."
[[ "$mode" == deploy ]] || exit 0
# Require an edge route to already exist. This probe must reject a forged direct origin.
# Edge provisioning requires separate authorised DNS/Front Door administration.
for name in IDENTITY_STAGE_CLIENT_SECRET_URI IDENTITY_STAGE_ENCRYPTION_KEY_URI IDENTITY_STAGE_EDGE_SECRET_URI; do
  [[ -n "${!name:-}" ]] || { echo "Missing secure staging setting: $name" >&2; exit 1; }
done
for uri in "$IDENTITY_STAGE_CLIENT_SECRET_URI" "$IDENTITY_STAGE_ENCRYPTION_KEY_URI" "$IDENTITY_STAGE_EDGE_SECRET_URI"; do
  [[ "$uri" =~ ^https://[a-zA-Z0-9-]+\.vault\.azure\.net/secrets/[a-zA-Z0-9-]+(/[a-fA-F0-9]+)?$ ]] || exit 1
done
[[ -s identity-stage.zip ]]
# An explicit operator approval plus the environment approval is required.
[[ "${IDENTITY_STAGE_ACTIVATION_APPROVED:-}" == true ]]
# Fail disabled if zip or activation verification fails.
disabled=0
rollback() {
  if [[ "$disabled" == 1 ]]; then
    az functionapp config appsettings set -g "$IDENTITY_STAGE_RG" -n "$IDENTITY_STAGE_FUNCTION" --settings IDENTITY_BFF_ENABLED=false -o none || echo "URGENT: disable staging BFF manually" >&2
  fi
}
trap rollback EXIT
az functionapp config appsettings set -g "$IDENTITY_STAGE_RG" -n "$IDENTITY_STAGE_FUNCTION" --settings IDENTITY_BFF_ENABLED=false -o none
disabled=1
az functionapp deployment source config-zip -g "$IDENTITY_STAGE_RG" -n "$IDENTITY_STAGE_FUNCTION" --src identity-stage.zip --build-remote false -o none
az functionapp config appsettings set -g "$IDENTITY_STAGE_RG" -n "$IDENTITY_STAGE_FUNCTION" --settings \
  IDENTITY_BFF_ENABLED=true IDENTITY_BFF_SILENT_BOOTSTRAP=true IDENTITY_BFF_COORDINATED_LOGOUT=true \
  "IDENTITY_BFF_TENANT_ID=$IDENTITY_STAGE_TENANT" "IDENTITY_BFF_CLIENT_ID=$IDENTITY_STAGE_APP_ID" \
  "IDENTITY_BFF_PUBLIC_ORIGIN=$IDENTITY_STAGE_ORIGIN" "IDENTITY_BFF_REDIRECT_URI=$callback" \
  "IDENTITY_BFF_PROPERTY_ID=$IDENTITY_STAGE_PROPERTY" "IDENTITY_BFF_STORAGE_ACCOUNT=$IDENTITY_STAGE_STORAGE" "IDENTITY_BFF_TABLE_PREFIX=$IDENTITY_STAGE_TABLE_PREFIX" \
  "IDENTITY_BFF_CLIENT_SECRET=@Microsoft.KeyVault(SecretUri=$IDENTITY_STAGE_CLIENT_SECRET_URI)" \
  "IDENTITY_BFF_ENCRYPTION_KEY=@Microsoft.KeyVault(SecretUri=$IDENTITY_STAGE_ENCRYPTION_KEY_URI)" \
  "IDENTITY_BFF_EDGE_SECRET=@Microsoft.KeyVault(SecretUri=$IDENTITY_STAGE_EDGE_SECRET_URI)" -o none
direct="https://$(az functionapp show -g "$IDENTITY_STAGE_RG" -n "$IDENTITY_STAGE_FUNCTION" --query defaultHostName -o tsv)"
IDENTITY_BFF_STAGING_URL="$IDENTITY_STAGE_ORIGIN" IDENTITY_BFF_DIRECT_API_URL="$direct" node scripts/verify-identity-bff-staging.mjs
disabled=0
echo "PASS: staging anonymous and negative-path probes. Authenticated browser acceptance still required."
