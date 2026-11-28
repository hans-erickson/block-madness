# Build environment for Block Madness (web-based aim-and-shoot brick-breaker).
# The project source is bind-mounted at /work by build.sh / run.sh; nothing is baked in.
FROM docker.io/library/node:24-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# Playwright Chromium for end-to-end smoke tests (DEC-008). Keep the version in step with
# @playwright/test in package.json; rebuild the image with ./build.sh --rebuild after changing it.
ARG PLAYWRIGHT_VERSION=1.65.1
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN npx -y playwright@${PLAYWRIGHT_VERSION} install --with-deps chromium \
 && chmod -R a+rx /ms-playwright \
 && rm -rf /var/lib/apt/lists/* /root/.npm

WORKDIR /work
CMD ["bash"]
