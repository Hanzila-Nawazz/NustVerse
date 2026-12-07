# Kubernetes deployment

`base` contains the API, three workers, Kong, NATS JetStream, Redis, MinIO, ClamAV, bucket initialization and network isolation. `overlays/aks` adds ingress-nginx, Let's Encrypt, Azure disk storage, external egress rules, autoscaling and Blob backups. `overlays/local` adds disposable PostgreSQL, Supabase Auth and Mailpit, uses fixed replica counts and keeps Kong on loopback through port forwarding.

The database backup CronJob stays suspended in the base and local overlay. AKS enables it alongside the separate MinIO snapshot job. See the [database restore runbook](../../docs/deploy/RESTORE.md) for local verification and quarterly recovery drills.

See [the Azure runbook](../../docs/deploy/AZURE_AKS.md) for cloud setup, secrets, release and operations. The base expects Secrets and the trust ConfigMap to exist. [The templates](templates/secrets.yml) list the AKS keys and contain empty values.

AKS gives both API and Kong the project HTTPS JWKS URL and an ES256 allowlist in their ConfigMaps.
Kong loads the public keys during pod startup. The local overlay uses HS256 with the locally
generated secret from `local-bootstrap.py`.

## Validate both overlays

```sh
kubectl kustomize infra/k8s/overlays/aks > /tmp/nustverse-aks.yml
kubectl kustomize infra/k8s/overlays/local > /tmp/nustverse-local.yml
kubeconform -strict -summary -schema-location '/path/to/schemas/{{.Group}}/{{.ResourceKind}}_{{.ResourceAPIVersion}}.json' \
  /tmp/nustverse-aks.yml /tmp/nustverse-local.yml infra/k8s/templates/*.yml
```

Use schemas for the target Kubernetes version, the KEDA `ScaledObject` CRD from its chart, and the cert-manager `Issuer` CRD from its chart. For the group-based schema layout above, put core objects under `v1/`. The schema filename for the KEDA resource is `keda.sh/scaledobject_v1alpha1.json`. Validate against the AKS API server with the runbook's server-side dry run too.

## Start a disposable local cluster

Use a Docker-backed kind cluster with enough space for its node images, application images, and PVCs. Docker Desktop users should allow at least 6 GiB of Docker memory. Stock kind uses no NetworkPolicy enforcement. Enable a policy-capable CNI before using the cluster for network-isolation tests. The local overlay has no Ingress or NodePort.

```bash
kind create cluster --name nustverse-local
export KUBE_CONTEXT=kind-nustverse-local
export NV_CA_DIR="$HOME/.nustverse/local-internal-ca"
export NV_STORAGE_HOST=files.localhost
infra/k8s/scripts/build-images.sh
for app in next-api file-check-worker notification-worker content-check-worker kong-config minio-init; do
  kind load docker-image "nustverse/$app:local" --name nustverse-local
done
# Load the pinned runtime images too if the kind node cannot reach public image registries.
kubectl kustomize infra/k8s/overlays/local | awk '$1 == "image:" {print $2}' | sort -u

python3 infra/k8s/scripts/local-bootstrap.py
infra/k8s/scripts/internal-tls.sh
kubectl --context "$KUBE_CONTEXT" apply -k infra/k8s/overlays/local
kubectl --context "$KUBE_CONTEXT" -n nustverse wait --for=condition=complete job/local-migrate job/minio-init --timeout=10m
kubectl --context "$KUBE_CONTEXT" -n nustverse rollout status deployment/next-api --timeout=8m
kubectl --context "$KUBE_CONTEXT" -n nustverse port-forward svc/kong 8000:8000
```

In a second terminal, run `curl -fsS http://localhost:8000/api/v1/healthz` and open `http://localhost:8000/api/docs`. File URLs use `http://files.localhost:8000`. Add `files.localhost` to your local hosts file pointing at `127.0.0.1` if your resolver does not handle the `.localhost` suffix. For email, forward `svc/mailpit` port `8025` and open `http://localhost:8025`. Seed an approved synthetic domain and catalogue before testing signup.

The local bootstrap preserves generated credentials on reuse. To apply additional database migrations to the same disposable cluster, rerun the bootstrap to update the SQL ConfigMap, then replace the completed `local-migrate` Job. To load a rebuilt local image at the same tag, restart its Deployment after loading it into kind. Keep your real data out of this overlay.
