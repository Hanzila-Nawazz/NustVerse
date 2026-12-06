# Kubernetes autoscaling

The executable manifests now live in [the AKS overlay](overlays/aks/keda-and-hpa.yml).
Keep the CPU HPAs for Next and Kong separate from KEDA's generated HPAs for the three
workers. Next and Kong can each run two or three replicas. Workers run at least one
replica for reconciliation and scheduled work, with a maximum of two and a 15-second
JetStream poll. Durable names match their Deployments and the stream is `NUSTVERSE_EVENTS`.
The local overlay stays at one replica and needs no autoscaler controllers.

Check both overlays with Kustomize and kubeconform, including the KEDA and cert-manager
schemas. Validate consumer monitoring and scaling on AKS before the pilot.
