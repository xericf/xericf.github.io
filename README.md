# ericfu.net

My front page: my name orbits a black hole. Throw it in, then dive after it.

Everything is drawn in the browser with plain JavaScript and WebGL 2. There are no libraries and no build step.

- **The light really bends.** Every pixel follows the path light takes around a non-spinning (Schwarzschild) black hole. The paths are worked out once per frame into a small table (`site/physics.js`), and the shaders look them up (`site/shaders.js`).
- **Time really slows down.** Home's clock runs at the true rate for your height above the horizon.
- **Falling in, the sky closes to a pinhole.** That is the true view for a ship whose engines hold it back as it sinks. (Dropped without engines, you would still see sky in 87% of all directions as you cross.)
- **It keeps itself smooth.** On slow machines it draws fewer pixels (`site/pace.js`).

## Run it

Needs Node 22 or newer.

    npm start         # http://localhost:4391
    npm test          # needs Chrome; set CHROME_PATH if it is not in the usual place
    npm run deploy    # publishes the last commit's site/ folder to GitHub Pages

Opening the page with `?test` adds `window.app`, which the tests use to step time and fly the craft.
