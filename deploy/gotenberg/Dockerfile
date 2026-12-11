# Gotenberg for Lecture Storage
# ----------------------------
# The official Gotenberg image (LibreOffice variant: the app only calls
# POST /forms/libreoffice/convert) plus the fonts that keep a converted PDF
# looking like the original document.
#
#   docker build -t lecture-gotenberg .
#   docker run --rm -p 3000:3000 \
#     -e API_ENABLE_BASIC_AUTH=true \
#     -e GOTENBERG_API_BASIC_AUTH_USERNAME=changeme \
#     -e GOTENBERG_API_BASIC_AUTH_PASSWORD=changeme \
#     lecture-gotenberg
#
# Then set in the Next.js app:
#   GOTENBERG_URL=http://localhost:3000
#   GOTENBERG_AUTH=Basic <base64 of "USERNAME:PASSWORD">
#
# This file was written without building it (no Docker in the author's
# environment). Read "What was not tested" in README.md before relying on it.

# Pinned on purpose: a new major version can change routes or defaults.
ARG GOTENBERG_VERSION=9.13.0
FROM gotenberg/gotenberg:${GOTENBERG_VERSION}-libreoffice

# The image runs as the unprivileged user "gotenberg"; installing needs root.
USER root

# Fonts the app promises (see the upload checkbox). The official image already
# ships them; installing them here makes that a guarantee of THIS image instead
# of a detail of the upstream Dockerfile that may change.
#
#   fonts-crosextra-carlito  metric-compatible with Calibri and Cambria, the
#                            default fonts of recent PowerPoint and Word files
#   fonts-liberation         metric-compatible with Arial, Times New Roman, Courier New
#   fonts-liberation2        same metrics, newer glyphs
#   fonts-noto-core          Noto Sans and Noto Serif: broad script coverage,
#                            Cyrillic included (the fallback for everything else)
RUN apt-get update -qq \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends \
      fonts-crosextra-carlito \
      fonts-liberation \
      fonts-liberation2 \
      fonts-noto-core \
 && rm -rf /var/lib/apt/lists/*

# Your own fonts (a university's typeface, fonts for a specific script):
# put .ttf or .otf files into the `fonts/` directory next to this file.
COPY fonts/ /usr/local/share/fonts/lecture-storage/

# Make fontconfig see everything, then fail the build now rather than at the
# first lecture that uses one of the families.
RUN fc-cache -f \
 && fc-list | grep -qi "Carlito" \
 && fc-list | grep -qi "Liberation Sans" \
 && fc-list | grep -qi "Noto Sans"

# Back to the unprivileged user, as in the official image.
USER gotenberg
