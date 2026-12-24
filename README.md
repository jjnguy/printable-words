# Printable Words Studio — 3D-Printable Word & Phrase Generator

Browser-based 3D STL word and phrase generator built with Three.js, OpenType.js, and ClipperLib. Type any word or short phrase to arrange the letters into a **single connected flat 3D print**, complete with a crisp **raised border** around every letter and a **subtle interior texture/pattern**.

## Live App
Once GitHub Pages finishes deploying, the generator is hosted at:
**https://jjnguy.github.io/printable-words/**

## Features
- **Automatic Single-Print Arrangement:** Packs adjacent letters (and stacks or bridges multi-word phrases, arcs, or playful bounced baselines) with exact silhouette contact solving so the entire word or phrase lifts off the print bed as **one solid flat print**.
- **Smart Dot & Island Merging (`i`, `j`, `!`, `?`, accents) + Built-in 3D-Printable Emoji (`❤️`, `⭐`, `🐾`, `😊`, etc.):** Automatically slides disconnected glyph dots, accents, and multi-pad emojis (like paw prints) into their main body while preserving each piece's raised border as a clear visual differentiator. Includes bold vector emoji support (hearts, stars, sparkles, smileys, paw prints, crowns, flowers, bolts, moons, clouds, clovers, music notes, flames, and gems) with a one-click insert bar.
- **Crisp Raised Borders & Subtle Interior Textures:** True constant-width 2D polygon offsetting creates an even raised border around outer edges and inner letter holes, paired with 7 slicer-friendly interior relief patterns (*Diagonal Ridges*, *Honeycomb*, *Chevron Waves*, *Diamond Knurl*, *Micro-Dots*, *Contour Ripples*, and *Crosshatch Weave*).
- **21 Curated Bold Fonts + Custom `.TTF` / `.OTF` Upload:** Preloaded with 21 3D-printer-friendly fonts across *Round*, *Sans*, *Serif*, *Script*, and *Display* categories, adjustable stroke boldness, optional hanging/keychain eyelets, and custom font file loading.
- **Auto-Persistence, Shareable Links & 100-Step Undo/Redo:** Automatically saves your text, active settings, and up to 100 undo/redo history checkpoints in `localStorage` across refreshes, and generates compact shareable `?c=...` links encoding your full word and design configuration.
- **Filament Color-Swap Ready & Binary STL / Multi-Part ZIP Export:** Distinct Z-heights for the base floor, interior texture, and taller raised border enable easy single-extruder pause-at-height color swaps—or export a 3-part multi-color ZIP archive with a `PRINT_MANIFEST.txt` for Bambu AMS / Prusa MMU setups.
