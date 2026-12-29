# Kolkata · A street walk

[**Explore the street in your browser**](https://george3232-foo.github.io/kolkata-street-walk/)

Walk along a tree-lined street in Kolkata, from the rickshaw stand to the textile shops and the cross street. The first visit loads about 28 MiB of geometry, daylight data and other assets. Use a browser with WebGL 2 enabled.

### Controls

- **Desktop:** walk with **W A S D**, drag to look around and hold **Shift** for a brisk walk. Double-click or press **L** for mouse capture; press **Esc** to release it.
- **Touch:** move with the left stick and drag anywhere else on the street to look around. Push the stick to its edge to walk faster.
- **Explore:** choose one of six places at the bottom of the screen or use **1–6**. Press **R** to return to the start. The question mark opens resolution, motion and footstep settings.

### Local development

With Node.js 24 and npm installed:

```sh
npm ci
npm test
npm run dev
```

Open `http://localhost:5214/`. To check the model, run `npm run validate`. For a production build, run `npm run build` and serve `dist/` with `npm run preview` after stopping the development server. `npm run offline` uses Python 3 to make a standalone `Kolkata_Walk.html`.

### Scene and deployment

The web scene uses Three.js, an instanced and meshopt-compressed GLB, and lighting traced from the original 3D geometry. The shaders combine baked indirect light, sun visibility, reflection probes and an AgX display transform. The lighting is static. A generic GLB viewer will display the geometry with different shading.

`main` contains the editable web client, scene assets and tests. The `gh-pages` branch serves the contents of `dist/` with an empty `.nojekyll` file. All asset paths are relative to the site root. See [third-party credits](public/Licenses.txt).
