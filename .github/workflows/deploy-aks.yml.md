# AKS release workflow

Run only by manual dispatch from `main` for the protected `production` environment.
Test the API, workers, local database migrations and Kong's JWKS rendering first.
Use the renderer's pinned Python requirements for the infrastructure tests. Authenticate the release
job to Azure with GitHub OIDC. Build the six release images serially and push their
Git SHA tags to ACR. Render the AKS overlay, validate it with server-side dry run,
apply it with the namespace-scoped release role, and check rollouts and public and
private gateway routes. The workload Secrets are prepared on the cluster by the
operator and are separate from the Azure identity.
