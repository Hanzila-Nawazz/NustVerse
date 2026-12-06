FROM python:3.13.3-alpine
WORKDIR /renderer
COPY kong/kong.yml kong/render.py ./
COPY kong/plugins/ ./plugins/
USER 1001:1001
ENTRYPOINT ["python", "/renderer/render.py"]
