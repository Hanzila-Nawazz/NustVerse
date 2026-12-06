# Kong configuration builder

Build from the `infra` context. Copy the existing renderer, service template and
plugins into a Python Alpine image. Run the renderer as UID 1001 in the Kong pod's
init container so the Kong process can read the private output.
