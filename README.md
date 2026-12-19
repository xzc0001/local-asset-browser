# Local Asset Browser

Open `index.html` in a recent desktop browser. Use Import Folder or Import Files to select your own legally obtained files. Images, animations, audio and video are grouped by source; use the search box, package sidebar, thumbnail motion and detail controls to browse. Browser support for folder selection varies; individual file selection is the fallback.

The interface recognizes regular supported media and compatible SGL and AO image/animation packages and PAK audio entries. Entries that cannot be decoded are not previewable. Imported files are processed locally, not uploaded. No game content, sample game files, generated indexes, source media, or build-time extraction is bundled.

The checked-in `archive-bundle.js` enables offline, no-server use. To rebuild it after modifying the decoder modules, run `node build-archive-bundle.mjs` from the project directory.

MIT licensed software. See LICENSE.
