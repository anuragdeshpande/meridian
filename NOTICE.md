# Copyright, Attribution & Modification Notice

**Meridian** is an Archipelago-themed desktop launcher derived from **Asyar**.

- **Upstream Project:** [Asyar](https://github.com/Xoshbin/asyar)
- **Original Author & Copyright:** Copyright (c) 2026 Khoshbin Ali (`<xoshbin@gmail.com>`)
- **Upstream License:**
  - Core Launcher (`asyar-launcher`, `asyar-raycast-runtime`, and Rust crates): `GPL-3.0-only`
  - SDK & Extension Builder (`asyar-sdk`, `asyar-ext-builder`): `MIT`
- **Derivative / Modifications:**
  - Modified and maintained by **Anurag Deshpande / Archipelago** on **2026-12-13**
  - Major changes from upstream Asyar:
    - Rebranded as **Meridian** (`com.archipelago.meridian`) with Archipelago minimal monochrome branding, obsidian/cyan design tokens, and standalone data/keychain isolation
    - Added native `application:quit` / `application:forceQuit`, `ActionTarget` declarative filtering, worker auto-restoration after package installation, and built-in **Quit Application** / **Force Quit Application** launcher actions
    - Decoupled upstream cloud subscription/paywall endpoints; legacy `.asyar` and `asyar:api:*` extension compatibility boundary retained during the beta period

## License Terms & Warranty Disclaimer

This program is free software: you can redistribute it and/or modify it under the terms
of the **GNU General Public License as published by the Free Software Foundation, version 3
only** (`GPL-3.0-only`). See [LICENSE](./LICENSE) for the full license text.

This program is distributed in the hope that it will be useful, **but WITHOUT ANY WARRANTY**;
without even the implied warranty of **MERCHANTABILITY** or **FITNESS FOR A PARTICULAR PURPOSE**.
See the GNU General Public License for more details.

The SDK (`meridian-sdk`) and extension builder (`meridian-ext-builder`) remain licensed
under the **MIT License**, preserving all original copyright notices.
