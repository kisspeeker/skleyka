FROM node:22-bookworm-slim AS node
FROM python:3.12-slim-bookworm
COPY --from=node /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
ENV PIP_NO_CACHE_DIR=1 PYTHONDONTWRITEBYTECODE=1 HOST=0.0.0.0 PORT=3000
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg curl libgomp1 libstdc++6 \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o 10001 -g 10001 -m 700 /app/.pending-results
COPY setup.sh requirements.txt assets.sha256 edit.py test_captions.py ./
RUN bash setup.sh && chmod a+r edit.py work/model/* && chmod a+rx bin/deep-filter
COPY --chmod=644 notifications.py capcloud.py serve_park.py process_video.py ./
COPY web/ web/
RUN chmod -R a+rX web
USER 10001:10001
RUN test -w /app/.pending-results && test -r work/model/model.bin \
    && node --version && bin/deep-filter --help >/dev/null \
    && .venv/bin/python -c "import edit, notifications, capcloud"
CMD ["/app/.venv/bin/python", "serve_park.py"]
