# Kong configuration builder

Build from the `infra` context. Install pinned binary wheels in a separate Alpine
stage and copy the installed packages, renderer, service template and plugins to the
runtime image. Run the renderer as UID 1001 in Kong's init container. It fetches the
public JWKS over HTTPS and writes the private configuration for Kong.
