# Extra fonts for the Gotenberg image

Put `.ttf` or `.otf` files in this directory. The image built from `../Dockerfile`
copies them to `/usr/local/share/fonts/lecture-storage/` and refreshes the font
cache, so LibreOffice can use them when it converts a document to PDF.

Use this for a font that the documents of your courses need and that the image
does not have, for example:

- a university's corporate typeface;
- a font for a script that the bundled families do not cover well.

Check the licence of every font you add: the image is distributed with your
deployment, so the font must allow that.

The fonts the app relies on (Carlito, Liberation, Noto Sans / Noto Serif) are
installed by the `Dockerfile` itself and do not belong here.

This file is the only content of the directory on purpose: it lets the build
copy an empty directory without failing.
