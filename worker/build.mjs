import { build } from "esbuild";
await build({
  entryPoints: ["worker/index.js"],
  plugins: [
    {
      name: "d1",
      setup(build) {
        build.onResolve({ filter: /\/store\.js$/ }, () => ({
          path: process.cwd() + "/worker/store.js",
        }));
      },
    },
  ],
  bundle: true,
  platform: "node",
  format: "esm",
  external: ["cloudflare:workers"],
  minify: true,
  outfile: "worker/dist/index.js",
});
