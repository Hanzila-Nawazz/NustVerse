# Deploy NustVerse to Azure AKS

This runbook deploys the backend. It assumes a reviewed release on `main`, an approved team Supabase project, a Gmail account with an app password, and control of two DNS names. The user interface is maintained separately. The API, workers, and data services run in the `nustverse` namespace. Ingress sends traffic to Kong, which serves the API and forwards only signed object transfers on the files hostname. Supabase Auth and PostgreSQL stay in Supabase.

## 1. Prepare your account and tools

Activate Azure for Students, then install Azure CLI, kubectl, kubelogin, Helm 3, Docker, PostgreSQL client tools, OpenSSL, Node.js, and DNS lookup tools. Run the commands from the repository root in Bash on Linux or WSL. If a team member already owns the Azure or Supabase resources, work with that owner instead of creating a second production deployment.

```bash
umask 077
NV_SECRET_DIR=$(mktemp -d)
export NV_SECRET_DIR
az login
az account list --output table
az account set --subscription '<Azure for Students subscription ID>'

export AKS_RESOURCE_GROUP=nustverse-rg
export AKS_CLUSTER_NAME=nustverse-aks
export AZURE_REGION='<region available to your subscription>'
export ACR_NAME='<globally unique lowercase alphanumeric registry name>'
export BLOB_ACCOUNT='<globally unique lowercase alphanumeric storage account name>'
export AKS_ADMIN_GROUP_ID='<Microsoft Entra group object ID>'
export NV_API_HOST='<API hostname you control>'
export NV_STORAGE_HOST='<files hostname you control>'
export NV_CLIENT_HOST='<HTTPS client hostname that will handle /verify>'
# Azure hostname that also serves the web client, so it works before the client domain's DNS exists.
export NV_WEB_HOST='<dns-label>.<region>.cloudapp.azure.com'
export SUPABASE_PROJECT_HOST='<project-ref>.supabase.co'
export LETSENCRYPT_EMAIL='<operations email>'
az aks get-versions --location "$AZURE_REGION" --output table
az vm list-usage --location "$AZURE_REGION" --output table
export AKS_VERSION='<supported 1.34 or 1.35 patch in your region>'
```

Use a region with quota for two system nodes and one optional scale-out node. The app requests are sized for two 4 GB nodes. AKS system-pool rules and regional VM availability can require a larger SKU. The example uses `Standard_F4s_v2` (4 vCPU, 8 GiB) for that pool. An Azure for Students account may lack the VM family quota, a suitable region, or Entra permissions. Resolve those in the subscription before continuing.

```bash
for provider in Microsoft.ContainerService Microsoft.ContainerRegistry Microsoft.Storage; do
  az provider register --namespace "$provider" --wait
done
az group create --name "$AKS_RESOURCE_GROUP" --location "$AZURE_REGION"
az acr create --resource-group "$AKS_RESOURCE_GROUP" --name "$ACR_NAME" --sku Basic --admin-enabled false
ACR_LOGIN_SERVER=$(az acr show --resource-group "$AKS_RESOURCE_GROUP" --name "$ACR_NAME" --query loginServer -o tsv)
export ACR_LOGIN_SERVER

az aks create --resource-group "$AKS_RESOURCE_GROUP" --name "$AKS_CLUSTER_NAME" \
  --kubernetes-version "$AKS_VERSION" --tier free --enable-managed-identity \
  --enable-aad --aad-admin-group-object-ids "$AKS_ADMIN_GROUP_ID" --disable-local-accounts \
  --node-vm-size Standard_F4s_v2 --node-osdisk-size 64 --node-count 2 \
  --enable-cluster-autoscaler --min-count 2 --max-count 3 \
  --network-plugin azure --network-plugin-mode overlay --network-dataplane cilium \
  --pod-cidr 10.244.0.0/16 --load-balancer-sku standard --generate-ssh-keys
az aks update --resource-group "$AKS_RESOURCE_GROUP" --name "$AKS_CLUSTER_NAME" --attach-acr "$ACR_NAME"

az aks get-credentials --resource-group "$AKS_RESOURCE_GROUP" --name "$AKS_CLUSTER_NAME"
kubelogin convert-kubeconfig -l azurecli
KUBE_CONTEXT=$(kubectl config current-context)
export KUBE_CONTEXT
kubectl get nodes -o wide
kubectl get storageclass managed-csi
kubectl apply -f infra/k8s/base/namespace.yml
```

If you reuse a cluster, verify Cilium policy support, the `managed-csi` class, and the pod CIDR. Change `KONG_TRUSTED_IPS` in the reviewed overlay configuration if its ingress pods use a different CIDR. The configuration trusts the ingress controller's `X-Real-IP` header and only permits that controller to reach Kong over the network.

## 2. Install ingress, certificates, and autoscaling

Install the pinned charts. Azure supplies the resource metrics API used by the CPU HPAs. KEDA supplies the external metrics API for the NATS stream.

```bash
helm repo add ingress-nginx https://kubernetes.github.io/ingress-nginx
helm repo add kedacore https://kedacore.github.io/charts
helm repo update
helm upgrade --install ingress-nginx ingress-nginx/ingress-nginx \
  --version 4.15.1 --namespace ingress-nginx --create-namespace --wait \
  --set controller.replicaCount=2 \
  --set controller.service.externalTrafficPolicy=Local \
  --set controller.config.use-forwarded-headers=false \
  --set controller.allowSnippetAnnotations=false

helm upgrade --install cert-manager oci://quay.io/jetstack/charts/cert-manager \
  --version v1.19.2 --namespace cert-manager --create-namespace --set crds.enabled=true --wait
helm upgrade --install keda kedacore/keda --version 2.20.2 \
  --namespace keda --create-namespace --wait

kubectl get apiservice v1beta1.metrics.k8s.io v1beta1.external.metrics.k8s.io
kubectl -n ingress-nginx get svc ingress-nginx-controller --watch
```

Ingress-nginx is the requested controller and its upstream project has retired. Review its status with the team before opening the pilot to students. Keep snippet annotations disabled. Schedule migration to a maintained controller with the team.

Once the ingress controller shows an external IPv4 address, add one DNS A record for `$NV_API_HOST` and one for `$NV_STORAGE_HOST`, both pointing to that address. Keep ports 80 and 443 reachable. Let's Encrypt needs port 80 for HTTP-01; the application redirects HTTP to HTTPS. Check with `dig +short "$NV_API_HOST"` and `dig +short "$NV_STORAGE_HOST"`. The client hostname and its certificate are managed by the client developer.

## 3. Prepare Supabase and Gmail

1. Have the database owner review and apply the numbered SQL migrations through `20261212000100` using the [database runbook](../database/hosted-deployment.md). Keep student signup disabled until the hook and administrator are ready.
2. In **Connect**, choose the IPv4-compatible **Session pooler**, port `5432`. Use four distinct restricted login roles. The usernames for the session pooler are `nustverse_api.<project-ref>`, `nustverse_scanner.<project-ref>`, `nustverse_content_check.<project-ref>` and `nustverse_notification.<project-ref>`. The owner must set strong, distinct passwords for those existing roles, for example using `\password nustverse_api` in an owner psql session. Percent-encode each password in its DSN. Use `postgresql://<role>.<project-ref>:<encoded-password>@<session-pooler-host>:5432/postgres?sslmode=verify-full`. Obtain the Supabase CA for this connection if required by the pooler's certificate chain. Use the supplied or system CA and keep hostname verification enabled.
3. Under **Project Settings > JWT Keys**, keep the current **ECC P-256 (ES256)** signing key with ID `e52abb46-858f-47ec-a795-5e7d9332fb7b`. Do not create an RSA key. Give both Kong and Next the public JWKS URL, `https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json`. The AKS renderer sets `SUPABASE_JWKS_URL` in both ConfigMaps from `SUPABASE_PROJECT_HOST`. Keep `SUPABASE_JWT_ALGORITHMS=ES256` in both. Under **API Keys**, give Next the publishable key or legacy public **anon** key. Keep the service-role key, secret key and legacy HS256 signing secret out of AKS. Clients with legacy HS256 access tokens need a refreshed session or a new sign-in.

   Kong's init container fetches the public JWKS over HTTPS and loads every allowed signing key by `kid`. Existing Kong pods use the key set they loaded at startup. Next independently checks the signature, issuer, audience and active session. It caches the key set for 15 minutes by default and refreshes after an unknown `kid` once its one-second cooldown has passed.

   For a planned rotation, confirm that the standby key is visible in the public JWKS, then roll Kong and wait for readiness before activating the key. If the new key appears only at activation, schedule the rotation and roll Kong as soon as the JWKS publishes it. Allow for temporary 401s during that window. Keep the previous key published until its access tokens expire. After removal, roll Kong again to remove it from the gateway. For an emergency revocation, roll Kong and Next after the updated JWKS is visible so they drop cached keys.
4. In **Authentication > Email > SMTP settings**, enable custom SMTP. Set host `smtp.gmail.com`, port `465`, username and sender address to the Gmail address, sender name to `NustVerse`, and password to a Google app password. Enable Google 2-Step Verification first. Keep **Confirm email** enabled. Use eight or more characters for passwords and require letters and digits. Set **Email OTP Expiration** to `86400` seconds and check the deployed Auth plan accepts that value. Keep mail rate limits within your Gmail account limits.
5. Under **Authentication > URL Configuration**, set **Site URL** to `https://$NV_CLIENT_HOST` and add the exact redirect `https://$NV_CLIENT_HOST/verify`. Under **Email Templates > Confirm signup**, use the [confirmation template](../../infra/auth/confirmation.html). The client reads `token_hash` and `type=signup` and posts them to `/api/v1/auth/verify`. For a manual API test, copy the token hash from the link and call the same endpoint. Keep it private.
6. Open **Authentication > Auth Hooks**, add **Before User Created**, select **Postgres**, select schema `public` and function `nustverse_before_user_created`, and enable the hook. Its URI is `pg-functions://postgres/public/nustverse_before_user_created`. Hosted Supabase cannot reach the internal HTTP callback, so the AKS configuration uses this database hook and needs no dashboard webhook signing secret. It rejects direct Supabase signups for disallowed domains too. The existing HTTP alternative uses `http://next-api.nustverse.svc.cluster.local:3000/api/v1/auth/hooks/before-user-created` and the same Standard Webhooks secret on the signer and in `SUPABASE_AUTH_HOOK_SECRET`. Use that alternative only in a separately configured private deployment. Kong always returns 404 for the callback and private readiness route.

### Test Microsoft sign-in

Apply migration `20261212000100` before releasing Next, then roll Kong with the updated public auth routes and deploy the web client. Match the web origin in the Next and Kong `CORS_ALLOWED_ORIGINS` values and allow the exact web URL ending in `/auth/callback` in Supabase. Keep the existing `/verify` URL for email. Use the single-tenant Azure provider with the NUST tenant and the optional email claim. The Supabase provider receives Microsoft's callback on `https://<project-ref>.supabase.co/auth/v1/callback`.

With an approved test account on an active allowed domain, open the deployed web client and choose **Sign in with Microsoft**. Verify the NUST Microsoft login, the return to the web client, and the first redirect to profile completion. Complete a profile in the mapped school, then sign in again with a same-site `next` target and verify the destination and a protected request. Test cancellation, an out-of-tenant account, and an account on an unlisted domain. Confirm a normal email signup still receives the verification email and can sign in once verified.

Supabase typically sets its confirmation timestamp when the provider verifies the email. The API also recognizes trusted identity verification for the matching account email and checks the tenant from the provider-owned identity record. Confirm the hosted identity includes the expected tenant claim before opening the flow to students. Existing backup restore reconstructs email identities from Auth users. Include Microsoft identity relinking in the recovery rehearsal.

## 4. Create Blob storage and the backup policy

Create two private containers in a dedicated Standard LRS account. Give each nightly job its own HTTPS-only, container-scoped SAS with read, create, write and list permissions. Azure handles lifecycle deletion. The example SAS URLs expire after 90 days. Assign an owner to rotate both before expiry and keep shell tracing disabled during secret setup.

```bash
az storage account create --resource-group "$AKS_RESOURCE_GROUP" --name "$BLOB_ACCOUNT" \
  --location "$AZURE_REGION" --sku Standard_LRS --kind StorageV2 \
  --https-only true --allow-blob-public-access false --min-tls-version TLS1_2

BLOB_KEY=$(az storage account keys list --resource-group "$AKS_RESOURCE_GROUP" --account-name "$BLOB_ACCOUNT" --query '[0].value' -o tsv)
export AZURE_STORAGE_KEY="$BLOB_KEY"
az storage container create --account-name "$BLOB_ACCOUNT" --name minio-backups --public-access off
az storage container create --account-name "$BLOB_ACCOUNT" --name postgres-backups --public-access off
BLOB_EXPIRY=$(date -u -d '+90 days' '+%Y-%m-%dT%H:%MZ')
BLOB_SAS=$(az storage container generate-sas --account-name "$BLOB_ACCOUNT" --name minio-backups \
  --permissions rcwl --expiry "$BLOB_EXPIRY" --https-only -o tsv)
printf 'AZURE_BLOB_SAS_URL=https://%s.blob.core.windows.net/minio-backups?%s\n' "$BLOB_ACCOUNT" "$BLOB_SAS" > "$NV_SECRET_DIR/azure-blob-backup.env"
BLOB_SAS=$(az storage container generate-sas --account-name "$BLOB_ACCOUNT" --name postgres-backups \
  --permissions rcwl --expiry "$BLOB_EXPIRY" --https-only -o tsv)
printf 'AZURE_BLOB_SAS_URL=https://%s.blob.core.windows.net/postgres-backups?%s\n' "$BLOB_ACCOUNT" "$BLOB_SAS" > "$NV_SECRET_DIR/database-backup-auth.env"
unset BLOB_KEY BLOB_SAS AZURE_STORAGE_KEY

az storage account management-policy create --resource-group "$AKS_RESOURCE_GROUP" \
  --account-name "$BLOB_ACCOUNT" --policy @infra/k8s/overlays/aks/backup-retention.json
az storage account blob-service-properties update --resource-group "$AKS_RESOURCE_GROUP" \
  --account-name "$BLOB_ACCOUNT" --enable-delete-retention true --delete-retention-days 7
```

The lifecycle command sets the account's complete policy, with both nightly prefixes retained for seven days. When updating another existing policy, preserve unrelated rules. Azure evaluates eligibility daily and may delete after the seven-day threshold. The proposal's seven-day soft-delete window applies after deletion and adds physical retention and storage cost.

## 5. Create Kubernetes Secrets and internal TLS

Create the following files inside `$NV_SECRET_DIR` with a private editor. Each line is `KEY=value`, without shell quotes. Enter your Supabase URLs and Gmail credentials, and use separate random values for each infrastructure password. `openssl rand -hex 32` produces a URL-safe value. Keep the files and private CA outside the checkout. Never paste their contents into logs or tickets.

| File | Required keys and values |
| --- | --- |
| `nustverse-next-api.env` | `DATABASE_URL` for the API role, `SUPABASE_ANON_KEY`, `SUPABASE_AUTH_HOOK_SECRET`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY` |
| `nustverse-file-check-worker.env` | `DATABASE_URL` for the scanner role, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY` |
| `nustverse-content-check-worker.env` | `DATABASE_URL` for the content role, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY` |
| `nustverse-notification-worker.env` | `DATABASE_URL` for the notification role |
| `smtp-auth.env` | `SMTP_USER`, `SMTP_PASS` (app password without spaces), `SMTP_FROM_ADDR` (same Gmail address) |
| `minio-root.env` | `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD` |
| `minio-backup-auth.env` | `MINIO_BACKUP_ACCESS_KEY`, `MINIO_BACKUP_SECRET_KEY` |
| `proxy-auth.env` | `TRUSTED_PROXY_SECRET`, at least 32 URL-safe characters |
| `redis-auth.env` | `REDIS_PASSWORD`, `REDIS_URL=rediss://:<same-password>@redis:6379/0` |
| `nats-auth.env` | `NATS_USER`, `NATS_PASSWORD`, `NATS_URL=tls://<same-user>:<same-password>@nats:4222` |
| `azure-blob-backup.env` | `AZURE_BLOB_SAS_URL` for MinIO, generated in step 4 |
| `database-backup-auth.env` | `AZURE_BLOB_SAS_URL` for PostgreSQL, generated in step 4, plus the `BACKUP_DATABASE_URL` below |

With a private editor, add `BACKUP_DATABASE_URL=postgresql://postgres.<project-ref>:<encoded-password>@<session-pooler-host>:5432/postgres` to `database-backup-auth.env`. Copy the hostname from **Connect > Session pooler** and percent-encode the database password. Leave URL parameters out. The pod enforces `sslmode=verify-full` with the same CA bundle as the API workers. Confirm the pooler accepts a PostgreSQL 17 client before enabling the schedule. An upgrade to a newer PostgreSQL major requires a matching or newer backup client.

Use the Supabase `postgres` login for this job. A restricted API login cannot dump all RLS-protected application rows or read the required fields in the Supabase-managed `auth.users` table. The dump sets transactions read-only and fails closed if RLS would filter the export. The underlying credential is privileged. Restrict access to this Secret to deployment operators, rotate the database password in coordination with its other users, and update the Secret after rotation.

Use five distinct MinIO access IDs for root, API, file scanner, content worker, and backup. The bootstrap Job creates the buckets and their access policies. For the API's required hook configuration field under the database-hook deployment, fill it with an unused random Standard Webhooks key:

```bash
printf 'SUPABASE_AUTH_HOOK_SECRET=v1,whsec_%s\n' "$(openssl rand -base64 32)" >> "$NV_SECRET_DIR/nustverse-next-api.env"
```

Run the command once, removing any blank hook key line first. The session pooler certificate is signed by the private `Supabase Root 2021 CA`, so the system CA bundle fails `verify-full`. Download that root (Dashboard > Database > Settings > SSL Configuration, or `prod-ca-2021.crt` from Supabase's download bucket), check that its SHA-256 fingerprint matches the root the pooler presents (`openssl s_client -starttls postgres -connect <pooler-host>:5432 -showcerts`), and set `NV_PG_CA` to it. Use only this single certificate: the full system bundle is too large for the `DB_CA_CERT` environment variable and Next fails with `argument list too long`. The workers load the file at `/pg-trust/ca.crt` and Next receives it as `DB_CA_CERT`.

```bash
# Supabase Root 2021 CA, verified against the pooler as described above.
export NV_PG_CA="$HOME/.nustverse/supabase-ca.crt"

nv_secret() {
  name=$1
  shift
  kubectl --context "$KUBE_CONTEXT" -n nustverse create secret generic "$name" \
    --from-env-file="$NV_SECRET_DIR/$name.env" "$@" --dry-run=client -o yaml |
    kubectl --context "$KUBE_CONTEXT" apply --server-side --field-manager=nustverse-bootstrap -f -
}
nv_secret nustverse-next-api --from-file="DB_CA_CERT=$NV_PG_CA"
nv_secret nustverse-file-check-worker
nv_secret nustverse-content-check-worker
nv_secret nustverse-notification-worker
nv_secret smtp-auth
nv_secret minio-root
nv_secret minio-backup-auth
nv_secret proxy-auth
nv_secret redis-auth
nv_secret nats-auth
nv_secret azure-blob-backup
nv_secret database-backup-auth
kubectl --context "$KUBE_CONTEXT" -n nustverse create secret generic supabase-db-ca \
  --from-file="ca.crt=$NV_PG_CA" --dry-run=client -o yaml |
  kubectl --context "$KUBE_CONTEXT" apply --server-side --field-manager=nustverse-bootstrap -f -

export NV_CA_DIR="$HOME/.nustverse/aks-internal-ca"
infra/k8s/scripts/internal-tls.sh
```

The script generates the private CA and individual NATS, Redis, and MinIO leaf certificates. Pods only receive the CA certificate and the leaf they serve. Protect and back up the signing key. Renew the leaves and restart NATS, Redis, MinIO, Kong and the API/workers before expiry. Replace the CA with a planned maintenance window. The built-in service DNS names must remain the same for certificate verification.

## 6. Publish the release and apply the AKS overlay

Run deployment commands from a reviewed checkout. Azure for Students subscriptions reject ACR Tasks (`TasksOperationsNotAllowed`), so `az acr build` is unavailable: build locally with the script below, which pushes and removes each image in turn. A manual run and the GitHub workflow use the same SHA-tagged image names.

```bash
RELEASE_SHA=$(git rev-parse HEAD)
export RELEASE_SHA
az acr login --name "$ACR_NAME"
# The public MinIO image no longer allows anonymous pulls. Push a copy you already hold to ACR once;
# render-aks.sh points the StatefulSet at $ACR_LOGIN_SERVER/mirror/minio.
docker tag quay.io/minio/minio:RELEASE.2025-09-07T16-13-09Z "$ACR_LOGIN_SERVER/mirror/minio:RELEASE.2025-09-07T16-13-09Z"
docker push "$ACR_LOGIN_SERVER/mirror/minio:RELEASE.2025-09-07T16-13-09Z"
NV_IMAGE_PREFIX="$ACR_LOGIN_SERVER/nustverse" NV_IMAGE_TAG="$RELEASE_SHA" \
  NV_PUSH_IMAGES=true infra/k8s/scripts/build-images.sh

rendered=$(mktemp)
infra/k8s/scripts/render-aks.sh > "$rendered"
kubectl --context "$KUBE_CONTEXT" apply --server-side --dry-run=server --field-manager=nustverse-release -f "$rendered"
kubectl --context "$KUBE_CONTEXT" apply --server-side --field-manager=nustverse-release -f "$rendered"
rm -f "$rendered"

kubectl -n nustverse wait --for=condition=complete "job/minio-init-$RELEASE_SHA" --timeout=10m
for svc in nats redis minio; do kubectl -n nustverse rollout status "statefulset/$svc" --timeout=8m; done
for svc in clamav kong next-api file-check-worker content-check-worker notification-worker; do
  kubectl -n nustverse rollout status "deployment/$svc" --timeout=8m
done
```

The three StatefulSets each run one persistent replica. Separate CPU HPAs keep Kong and Next between two and three replicas in AKS. KEDA manages the autoscaler for each of the three workers, with one warm replica for recovery and scheduled work. A new release receives a new MinIO Job name so it can update bucket policies and credentials without changing an existing Job's immutable pod template.

### Profile avatar storage (December 2026)

The first release with profile pictures adds a private `avatars` MinIO bucket. No new Secret is needed. The normal release steps above do everything, provided the release includes these images and the new MinIO Job:

1. Apply migration `20261212000200_add_profile_avatars` to Supabase through the usual reviewed migration process before the new API image starts serving.
2. Rebuild and push the `minio-init` image (it bakes `infra/minio/init.sh` as `/usr/local/bin/minio-bootstrap`), `next-api`, and `kong-config` (it bakes `infra/kong/render.py`) with `infra/k8s/scripts/build-images.sh`, as above.
3. Apply the rendered overlay. `STORAGE_AVATAR_BUCKET: avatars` comes from the `app-config` and `storage-config` ConfigMaps; keep that value, because the Kong storage route names the `avatars` bucket.
4. Wait for `job/minio-init-$RELEASE_SHA` to complete. It creates the private bucket and updates the `next-api` policy (read, write and delete on `avatars/*` only). If you ever reuse an existing Job name, delete that Job and apply again, because a completed Job does not rerun.
5. Wait for the `kong` and `next-api` rollouts. Then check that `https://$NV_STORAGE_HOST/avatars/<uuid>/<uuid>` without a signature returns 403, and that a profile `avatar_url` opens as an image.

The nightly backup CronJob also copies the `avatars` bucket after the overlay is applied.

### Set up GitHub Actions releases

Create a Microsoft Entra app and service principal for releases, then create a federated credential on the **app registration**. Set issuer to `https://token.actions.githubusercontent.com`, audience to `api://AzureADTokenExchange`, and subject to `repo:<owner>/<repo>:environment:production`. No client secret is needed.

Set the GitHub **production** environment to require a reviewer and allow only `main`. Add environment secrets `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, and `LETSENCRYPT_EMAIL`. Add environment variables `ACR_NAME`, `AKS_RESOURCE_GROUP`, `AKS_CLUSTER_NAME`, `NV_API_HOST`, `NV_STORAGE_HOST`, `NV_CLIENT_HOST`, `NV_WEB_HOST`, and `SUPABASE_PROJECT_HOST`.

With Azure role assignment and AKS administrator privileges, give the service principal ACR push access and the right to fetch user credentials. Use the **service principal object ID** for Azure assignments. Bind the release role to the Entra identity's Kubernetes username, which you can confirm with `kubectl auth whoami` when authenticated as that identity.

```bash
ACR_ID=$(az acr show -n "$ACR_NAME" -g "$AKS_RESOURCE_GROUP" --query id -o tsv)
AKS_ID=$(az aks show -n "$AKS_CLUSTER_NAME" -g "$AKS_RESOURCE_GROUP" --query id -o tsv)
SP_OBJECT_ID='<service principal object ID>'
RELEASE_KUBE_USER='<Kubernetes username for the release service principal>'
for role in AcrPush Reader; do
  az role assignment create --assignee-object-id "$SP_OBJECT_ID" --assignee-principal-type ServicePrincipal \
    --role "$role" --scope "$ACR_ID"
done
az role assignment create --assignee-object-id "$SP_OBJECT_ID" --assignee-principal-type ServicePrincipal \
  --role 'Azure Kubernetes Service Cluster User Role' --scope "$AKS_ID"
kubectl apply -f infra/k8s/templates/deployer-role.yml
kubectl -n nustverse create rolebinding nustverse-release --role=nustverse-release --user="$RELEASE_KUBE_USER"
```

Run **Actions > Deploy NustVerse to AKS > Run workflow** on `main`. The workflow runs tests, builds and pushes the six images to ACR, applies the overlay, then waits for the rollout and checks the public API. It uses the pre-created AKS Secrets.

## 7. Verify TLS, health and access

```bash
kubectl -n nustverse get pods,svc,pvc,ingress,hpa,scaledobject
kubectl -n nustverse get certificate,order,challenge
kubectl -n nustverse wait --for=condition=ready certificate/nustverse-api-public-tls \
  certificate/nustverse-storage-public-tls --timeout=10m
curl -fsS "https://$NV_API_HOST/api/v1/healthz"
for path in /api/v1/readyz /api/v1/auth/hooks/before-user-created; do
  curl -sS -o /dev/null -w '%{http_code}\n' "https://$NV_API_HOST$path"
done
curl -sS -o /dev/null -w '%{http_code}\n' "https://$NV_STORAGE_HOST/minio/health/live"
```

The public health check should return 200. The last three commands should return 404. Open `https://$NV_API_HOST/api/docs` and check that a protected endpoint returns 401 without a JWT. A cluster administrator can inspect private readiness with `kubectl -n nustverse port-forward svc/next-api 3000:3000`, then `curl -fsS http://localhost:3000/api/v1/readyz`. Keep port forwards on localhost.

### Web client hostnames

The `web` Deployment serves the Next.js client from `web/`. Its Ingress answers on `NV_CLIENT_HOST`, `www.NV_CLIENT_HOST` and `NV_WEB_HOST`, each with its own certificate. Azure for Students allows only three public IP addresses per region, and the cluster already uses all three (the API load balancer, the files load balancer and outbound traffic). So `NV_WEB_HOST` reuses the DNS label of the API load balancer, for example `nustverse-api.indiasouthcentral.cloudapp.azure.com`, instead of adding a load balancer.

To serve the client domain, add these records at the DNS provider. The client certificate is issued automatically once they resolve:

| Name | Type | Value |
| --- | --- | --- |
| `@` (the client domain) | A | the external IP of `ingress-nginx-controller` |
| `www` | CNAME | the API load balancer's `cloudapp.azure.com` hostname |

Check with `kubectl -n nustverse get certificate nustverse-web-public-tls`.

## 8. Bootstrap the first administrator

Use the approved catalogue import if you have it. In an empty project, the database owner can run this SQL in the Supabase SQL Editor after replacing the example values with approved ones. If the exact domain is shared across schools, omit the school association by passing `NULL` in the final insert.

```sql
WITH campus AS (
  INSERT INTO public.campuses(code, name, city)
  VALUES ('EXAMPLE', 'Example Campus', 'Example City') RETURNING id
), school AS (
  INSERT INTO public.schools(campus_id, name, abbreviation)
  SELECT id, 'Example School', 'EXS' FROM campus RETURNING id
), programme AS (
  INSERT INTO public.programmes(school_id, name, duration_years)
  SELECT id, 'Example Programme', 4 FROM school RETURNING id, school_id
), domain AS (
  INSERT INTO public.allowed_email_domains(domain, school_id, is_active)
  SELECT 'students.example.edu', school_id, true FROM programme RETURNING domain
)
SELECT programme.id AS programme_id, domain.domain FROM programme CROSS JOIN domain;
```

Enable signup temporarily for the intended administrator, run the app's register and verify flow, and complete their profile with `PUT /api/v1/me/profile`. Send the programme UUID from the approved catalogue in that request. See the [API guide](../api/API_GUIDE.md) for the payloads. Disable signup again until the pilot starts if it is still private.

Copy that account's UUID from **Authentication > Users**. In the Supabase SQL Editor, the database owner runs the following once using the confirmed user's UUID, after independently verifying their approved identity:

```sql
BEGIN;
LOCK TABLE public.user_roles IN SHARE ROW EXCLUSIVE MODE;
DO $$
DECLARE admin_id constant uuid := '<confirmed administrator UUID>';
BEGIN
  IF EXISTS (SELECT 1 FROM public.user_roles WHERE role_code = 'administrator') THEN
    RAISE EXCEPTION 'An administrator already exists';
  END IF;
  IF NOT app_private.is_active_student(admin_id) THEN
    RAISE EXCEPTION 'Administrator needs verified email and a complete, active profile';
  END IF;
  INSERT INTO public.user_roles(user_id, role_code, granted_by)
    VALUES (admin_id, 'administrator', admin_id);
  INSERT INTO public.audit_log(actor_id, entity_type, entity_id, action, reason)
    VALUES (admin_id, 'user', admin_id, 'bootstrap_administrator', 'Approved first administrator');
END;
$$;
COMMIT;
```

Log in again through `POST /api/v1/auth/login`. Use the resulting bearer token for admin calls. Read it into your shell without echoing and unset it afterwards.

```bash
read -rs -p 'Administrator access token: ' ADMIN_TOKEN; printf '\n'
curl -fsS "https://$NV_API_HOST/api/v1/admin/domains" -H "Authorization: Bearer $ADMIN_TOKEN"
curl -fsS -X POST "https://$NV_API_HOST/api/v1/admin/domains" \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' \
  -d '{"domain":"students.example.edu","reason":"Approved institutional registration domain"}'
unset ADMIN_TOKEN
```

Include `school_id` when the domain is exclusive to a school. Enable signup for the pilot after testing an allowed signup, a denied domain through both the API and direct Supabase Auth, confirmation email delivery, role checks, a signed file upload through review, and a signed clean-file download. Verify an unsigned object request is denied and the quarantine bucket cannot be downloaded through Kong.

## 9. Monitor and verify backups

Check Container Insights costs before enabling it. Install the add-on for a team-approved Log Analytics workspace and keep a low ingestion cap. In Azure Portal, open the AKS cluster and use **Insights** to view node pressure, restarts and pod logs. Filter on `nustverse`; exclude unnecessary namespaces in the data collection rule. Alert on restarts, failed Jobs, missing backups, PVC usage and sustained consumer lag.

```bash
az provider register --namespace Microsoft.Insights --wait
az provider register --namespace Microsoft.OperationalInsights --wait
az aks enable-addons --resource-group "$AKS_RESOURCE_GROUP" --name "$AKS_CLUSTER_NAME" \
  --addons monitoring --workspace-resource-id '<approved Log Analytics workspace resource ID>'
kubectl top pods -n nustverse --containers
kubectl -n nustverse get hpa,scaledobject,cronjob,jobs
```

The MinIO CronJob runs nightly at 21:00 UTC (02:00 PKT). It copies both private buckets to dated Blob prefixes and writes a `COMPLETE` blob only after both copies succeed. Azure's lifecycle rule expires backups after seven days. Run and verify a manual backup before launch:

```bash
job="minio-backup-check-$(date -u +%s)"
kubectl -n nustverse create job --from=cronjob/minio-backup "$job"
kubectl -n nustverse wait --for=condition=complete "job/$job" --timeout=3h
kubectl -n nustverse logs "job/$job"
```

In the storage account, check that both bucket directories and the marker exist under `minio-backups/nightly/<timestamp>/`. Empty buckets have no blobs. Use the Storage Blob Data Reader role for inspection.

Supabase Free provides no scheduled backups for the team project. The AKS `database-backup` CronJob runs at 20:00 UTC (01:00 PKT). It uploads one compressed archive under `postgres-backups/nightly/` per successful run. Azure manages encryption at rest. Run this check with the database owner before launch and outside the scheduled job's window:

```bash
job="database-backup-check-$(date -u +%s)"
kubectl -n nustverse create job --from=cronjob/database-backup "$job"
kubectl -n nustverse wait --for=condition=complete "job/$job" --timeout=60m
kubectl -n nustverse logs "job/$job" -c dump
kubectl -n nustverse logs "job/$job" -c upload
az storage blob list --account-name "$BLOB_ACCOUNT" --container-name postgres-backups \
  --prefix nightly/ --auth-mode login --query '[].name' -o tsv
```

If a Job fails, use `kubectl -n nustverse describe job "$job"` and check the failing container's logs. The dump and upload containers log their status and phase with credential-free messages. The CronJob keeps three failed Jobs and forbids overlapping scheduled runs.

Create an Azure Monitor log alert with an action group for the operations owner. Evaluate the query below every 15 minutes over 30 minutes and alert when the result count is greater than zero. Container Insights must collect `KubeEvents` and `ContainerLogV2` for `nustverse`.

```kusto
union
    (KubeEvents
     | where Namespace == "nustverse" and ObjectKind == "Job" and Name startswith "database-backup-"
     | where Reason in ("BackoffLimitExceeded", "DeadlineExceeded")
     | project TimeGenerated, JobOrPod = Name, Detail = Reason),
    (ContainerLogV2
     | where PodNamespace == "nustverse" and PodName startswith "database-backup-"
     | extend Detail = tostring(LogMessage)
     | where Detail contains "database-backup status=failed"
     | project TimeGenerated, JobOrPod = PodName, Detail)
```

Create a separate missing-backup alert. Evaluate hourly and notify the same action group if the following query returns a row. The 27-hour threshold allows for the scheduling and execution deadlines.

```kusto
ContainerLogV2
| where TimeGenerated > ago(27h) and PodNamespace == "nustverse" and PodName startswith "database-backup-"
| where tostring(LogMessage) contains "database-backup status=complete phase=upload"
| summarize uploads = count()
| where uploads == 0
```

Schedule the first private recovery rehearsal before launch, then repeat quarterly. Use the [restore runbook](RESTORE.md).

## 10. Control cost and troubleshoot

For a planned shutdown, stop accepting writes and confirm the latest backup completed. AKS stop/start retains the cluster configuration and PVCs. It interrupts the API, workers, and backup schedule. Disks, registry, Blob storage, monitoring, and the public IP can still incur charges.

```bash
az aks stop --resource-group "$AKS_RESOURCE_GROUP" --name "$AKS_CLUSTER_NAME"
az aks start --resource-group "$AKS_RESOURCE_GROUP" --name "$AKS_CLUSTER_NAME"
kubectl get nodes
kubectl -n nustverse get pods,pvc,ingress
```

Set an Azure budget and review spending before increasing node limits or retention. The small single-replica data services can be unavailable during node or disk replacement. Schedule recovery drills and size up only after observing real memory and CPU use.

| Symptom | Check |
| --- | --- |
| Cluster creation fails | Check regional SKU availability, system-pool restrictions, VM-family vCPU quota and Azure for Students permissions. |
| `ImagePullBackOff` | Check that ACR has the exact SHA tag and that the AKS kubelet identity has pull access. IAM changes can take several minutes. |
| Pod is Pending or OOMKilled | Run `kubectl -n nustverse describe pod <pod>`. Check PVC binding, available node memory and autoscaler limits. ClamAV is the largest pod. |
| Certificate stays pending | Check both DNS records and port 80, then describe the cert-manager Challenge. Remove stale AAAA records if the ingress only has IPv4. |
| API readiness stays down | Check the MinIO bootstrap Job, restricted PostgreSQL credentials, pooler CA and hostname, NATS TLS and Redis TLS. Inspect `kubectl -n nustverse logs deploy/next-api`. |
| Auth accepts a forbidden domain or rejects a good one | Check the native hook selection, execute permissions, and the exact active row in the admin domains list. |
| A new access token fails at Kong or Next | Check the configured issuer, audience and JWKS URL. Confirm the ES256 key ID appears in the public JWKS and Kong has rolled since it was published. |
| SMTP fails | Check Gmail app password, sender address, account limits and TCP 465 egress. Test verification mail and notification mail separately. |
| Signed file request is rejected | Use the exact files hostname, URL, content length and content type returned by the API. Check that ingress is preserving the Host and path, and that the clock is correct. |
| KEDA shows Unknown | Check the KEDA operator logs and the NATS monitoring Service on 8222. Workers create their durable consumers asynchronously after JetStream is ready. |
| MinIO backup fails | Check SAS expiry, the `minio-backups` container, Azure egress and the backup reader's MinIO policies. A run without `COMPLETE` is incomplete. |
| Database backup fails | On the dump step, check the pooler hostname and port, CA, database password, version and free ephemeral storage. On the upload step, check SAS expiry, the `postgres-backups` container and Azure egress. |

See the [Kubernetes local guide](../../infra/k8s/README.md) for an isolated Docker-backed kind deployment.
