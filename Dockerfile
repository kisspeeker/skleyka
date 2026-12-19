FROM python:3.12-slim-bookworm
WORKDIR /app
ENV PIP_NO_CACHE_DIR=1 PYTHONDONTWRITEBYTECODE=1 HOST=0.0.0.0 PORT=3000
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg curl libgomp1 \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o 10001 -g 10001 -m 700 /app/.pending-results
COPY setup.sh requirements.txt assets.sha256 edit.py test_captions.py ./
RUN bash setup.sh && chmod a+r edit.py
COPY --chmod=644 serve_park.py process_video.py ./
COPY web/ web/
RUN chmod -R a+rX web
USER 10001:10001
CMD ["/app/.venv/bin/python", "serve_park.py"]
