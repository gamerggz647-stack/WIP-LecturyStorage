# Folium PDF converter: Gotenberg (LibreOffice) for a free Hugging Face Space.
# Turns Word and PowerPoint files into PDF. See README.md for the steps.
FROM gotenberg/gotenberg:8

# Fonts the lectures use, so the PDF looks like the document:
# Carlito/Caladea are metric twins of Calibri/Cambria, Noto covers Cyrillic and Latin Extended.
USER root
RUN apt-get update -qq \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends \
      fonts-crosextra-carlito fonts-crosextra-caladea fonts-noto-core fonts-dejavu-core fonts-liberation \
 && rm -rf /var/lib/apt/lists/*
USER gotenberg

# Hugging Face sends traffic to port 7860 (app_port in README.md).
EXPOSE 7860

# - Basic auth is required: the Space is public, the converter must not be. The
#   user name and password come from the Space's secrets (see README.md); without
#   them the service refuses to start, so it can never run open by mistake.
# - Only the LibreOffice routes are needed; the Chromium routes are switched off.
# - A first conversion starts LibreOffice, which can take a while on a shared CPU.
CMD ["gotenberg", \
     "--api-port=7860", \
     "--api-timeout=55s", \
     "--api-enable-basic-auth", \
     "--chromium-disable-routes=true", \
     "--libreoffice-start-timeout=60s"]
