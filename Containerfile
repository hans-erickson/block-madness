# Build environment for Block Madness (web-based Breakout-style game).
# The project source is bind-mounted at /work by build.sh; nothing is baked in.
FROM docker.io/library/node:24-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /work
CMD ["bash"]
