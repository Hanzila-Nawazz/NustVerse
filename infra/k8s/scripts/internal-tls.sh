#!/bin/sh
set -eu
umask 077
: "${KUBE_CONTEXT:?Set the target kubectl context}"
: "${NV_CA_DIR:?Set an absolute, private directory for CA files outside the checkout}"
: "${NV_STORAGE_HOST:?Set the storage hostname (127.0.0.1 for local)}"
case "$NV_CA_DIR" in /*) ;; *) echo 'NV_CA_DIR must be an absolute path' >&2; exit 1;; esac
case "$NV_STORAGE_HOST" in *[!a-z0-9.-]*|'') echo 'Invalid storage hostname' >&2; exit 1;; esac

mkdir -p "$NV_CA_DIR"
chmod 700 "$NV_CA_DIR"
if [ ! -e "$NV_CA_DIR/ca.key" ] && [ ! -e "$NV_CA_DIR/ca.crt" ]; then
  openssl req -x509 -newkey rsa:3072 -nodes -sha256 -days 730 \
    -subj '/CN=NustVerse internal CA' \
    -addext 'basicConstraints=critical,CA:TRUE,pathlen:0' \
    -addext 'keyUsage=critical,keyCertSign,cRLSign' \
    -keyout "$NV_CA_DIR/ca.key" -out "$NV_CA_DIR/ca.crt" 2>/dev/null
fi
openssl x509 -checkend 34560000 -noout -in "$NV_CA_DIR/ca.crt" >/dev/null
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
for service in nats redis minio; do
  san="DNS:$service,DNS:$service.nustverse,DNS:$service.nustverse.svc,DNS:$service.nustverse.svc.cluster.local"
  if [ "$service" = minio ]; then
    case "$NV_STORAGE_HOST" in
      127.0.0.1) san="$san,IP:127.0.0.1" ;;
      *) san="$san,DNS:$NV_STORAGE_HOST" ;;
    esac
  fi
  if [ "$service" = redis ]; then san="$san,IP:127.0.0.1"; fi
  printf 'subjectAltName=%s\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n' "$san" > "$work/extensions"
  openssl req -new -newkey rsa:2048 -nodes -subj "/CN=$service" \
    -keyout "$work/$service.key" -out "$work/$service.csr" 2>/dev/null
  openssl x509 -req -in "$work/$service.csr" -CA "$NV_CA_DIR/ca.crt" -CAkey "$NV_CA_DIR/ca.key" \
    -set_serial "0x$(openssl rand -hex 16)" -sha256 -days 365 -extfile "$work/extensions" \
    -out "$work/$service.crt" 2>/dev/null
done

kubectl --context "$KUBE_CONTEXT" -n nustverse create configmap nustverse-internal-ca \
  --from-file="ca.crt=$NV_CA_DIR/ca.crt" --dry-run=client -o yaml |
  kubectl --context "$KUBE_CONTEXT" apply --server-side --field-manager=nustverse-bootstrap -f -
for service in nats redis minio; do
  if [ "$service" = minio ]; then
    # MinIO's native certificate loader uses these names.
    kubectl --context "$KUBE_CONTEXT" -n nustverse create secret generic minio-tls \
      --from-file="public.crt=$work/minio.crt" --from-file="private.key=$work/minio.key" --dry-run=client -o yaml |
      kubectl --context "$KUBE_CONTEXT" apply --server-side --field-manager=nustverse-bootstrap -f -
  else
    kubectl --context "$KUBE_CONTEXT" -n nustverse create secret tls "$service-tls" \
      --cert="$work/$service.crt" --key="$work/$service.key" --dry-run=client -o yaml |
      kubectl --context "$KUBE_CONTEXT" apply --server-side --field-manager=nustverse-bootstrap -f -
  fi
done
